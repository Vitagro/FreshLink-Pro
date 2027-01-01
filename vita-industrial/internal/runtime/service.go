package runtime

import (
 "context"
 "crypto/rand"
 "crypto/subtle"
 "encoding/hex"
 "encoding/json"
 "errors"
 "fmt"
 "io"
 "log"
 "net/http"
 "os"
 "strings"
 "time"

 "github.com/jackc/pgx/v5/pgxpool"
 "github.com/nats-io/nats.go"
 "vita-industrial/internal/contracts"
)
type Service struct { DB *pgxpool.Pool; JS nats.JetStreamContext; Tenant, Site string; Token, ReadToken string; SimURL string; Mode string }
func UUID() string {var b [16]byte; if _,err:=rand.Read(b[:]);err!=nil{panic(err)};b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;h:=hex.EncodeToString(b[:]);return h[:8]+"-"+h[8:12]+"-"+h[12:16]+"-"+h[16:20]+"-"+h[20:]}
func New(ctx context.Context,mode string)(*Service,func(),error){
 s:=&Service{Mode:mode,Tenant:os.Getenv("VITA_TENANT"),Site:os.Getenv("VITA_SITE"),Token:os.Getenv("VITA_API_TOKEN"),ReadToken:os.Getenv("VITA_READ_TOKEN"),SimURL:os.Getenv("VITA_SIM_URL")}
 if s.Tenant==""||s.Site==""||os.Getenv("DATABASE_URL")==""{return nil,nil,errors.New("missing database scope/config")}
 db,err:=pgxpool.New(ctx,os.Getenv("DATABASE_URL"));if err!=nil{return nil,nil,err};s.DB=db
 if err=db.Ping(ctx);err!=nil{db.Close();return nil,nil,err}
 if mode=="wms"{if len(s.Token)<32||len(s.ReadToken)<32||s.ReadToken==s.Token{db.Close();return nil,nil,errors.New("distinct API/read tokens of >=32 chars required")};return s,db.Close,nil}
 nc,err:=nats.Connect(os.Getenv("NATS_URL"),nats.Name("vita-"+mode),nats.MaxReconnects(-1),nats.Timeout(5*time.Second));if err!=nil{db.Close();return nil,nil,err}
 js,err:=nc.JetStream();if err!=nil{nc.Close();db.Close();return nil,nil,err};s.JS=js
 if _,err=js.StreamInfo("VITA");err!=nil{if _,err=js.AddStream(&nats.StreamConfig{Name:"VITA",Subjects:[]string{"vita.>"},Storage:nats.FileStorage,MaxAge:7*24*time.Hour,Duplicates:10*time.Minute});err!=nil{if _,err=js.StreamInfo("VITA");err!=nil{nc.Close();db.Close();return nil,nil,err}}}
 return s,func(){nc.Close();db.Close()},nil
}
type Request struct{
 LPN string `json:"lpn_id"`; SKU string `json:"sku_id"`; Lot string `json:"lot_id"`; UOM string `json:"uom"`; Quantity int64 `json:"quantity"`; Status string `json:"status"`
 Reference string `json:"reference"`; SLA time.Time `json:"sla"`; Cutoff *time.Time `json:"cutoff"`; Priority int `json:"priority"`; Line string `json:"line_id"`; Strategy *string `json:"strategy"`
 Balance string `json:"balance_id"`; Count string `json:"count_id"`; Observed int64 `json:"observed"`; TargetLPN string `json:"target_lpn_id"`
}
func auth(r *http.Request,token string)bool{return len(token)>=32&&subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")),[]byte("Bearer "+token))==1}
func jsonResponse(w http.ResponseWriter,status int,v any){w.Header().Set("Content-Type","application/json");w.WriteHeader(status);_ =json.NewEncoder(w).Encode(v)}
func (s *Service) Handler()http.Handler{
 mux:=http.NewServeMux()
 mux.HandleFunc("GET /healthz",func(w http.ResponseWriter,r *http.Request){ctx,c:=context.WithTimeout(r.Context(),2*time.Second);defer c();if s.DB.Ping(ctx)!=nil{jsonResponse(w,503,map[string]string{"status":"unavailable"});return};jsonResponse(w,200,map[string]string{"status":"ok"})})
 mux.HandleFunc("GET /v1/status",func(w http.ResponseWriter,r *http.Request){
  if !auth(r,s.Token)&&!auth(r,s.ReadToken){jsonResponse(w,401,map[string]string{"error":"unauthorized"});return}
  var raw []byte;err:=s.DB.QueryRow(r.Context(),`SELECT jsonb_build_object('stock',COALESCE((SELECT sum(on_hand) FROM vita.stock_balance WHERE tenant_id=$1 AND site_id=$2),0),'reserved',COALESCE((SELECT sum(reserved) FROM vita.stock_balance WHERE tenant_id=$1 AND site_id=$2),0),'missions',COALESCE((SELECT jsonb_object_agg(state,n) FROM (SELECT state,count(*) n FROM vita.mission WHERE tenant_id=$1 AND site_id=$2 GROUP BY state) q),'{}'::jsonb),'jobs',COALESCE((SELECT jsonb_object_agg(state,n) FROM (SELECT state,count(*) n FROM vita.wcs_job WHERE tenant_id=$1 AND site_id=$2 GROUP BY state) q),'{}'::jsonb))`,s.Tenant,s.Site).Scan(&raw)
  if err!=nil{jsonResponse(w,503,map[string]string{"error":"database"});return};w.Header().Set("Content-Type","application/json");_,_=w.Write(raw)
 })
 mux.HandleFunc("GET /v1/lines/{id}",func(w http.ResponseWriter,r *http.Request){if !auth(r,s.Token)&&!auth(r,s.ReadToken){jsonResponse(w,401,map[string]string{"error":"unauthorized"});return};var raw []byte;err:=s.DB.QueryRow(r.Context(),`SELECT jsonb_build_object('line_id',l.line_id,'demand',l.demand,'missions',COALESCE((SELECT jsonb_agg(jsonb_build_object('mission_id',m.mission_id,'state',m.state,'exception',m.exception_code)) FROM vita.mission m JOIN vita.reservation r USING(tenant_id,site_id,reservation_id) WHERE r.tenant_id=l.tenant_id AND r.site_id=l.site_id AND r.line_id=l.line_id),'[]'::jsonb)) FROM vita.order_line l WHERE l.tenant_id=$1 AND l.site_id=$2 AND l.line_id=$3`,s.Tenant,s.Site,r.PathValue("id")).Scan(&raw);if err!=nil{jsonResponse(w,404,map[string]string{"error":"not_found"});return};w.Header().Set("Content-Type","application/json");_,_=w.Write(raw)})
 s.erpRoutes(mux)
 mux.HandleFunc("POST /v1/wms/{action}",func(w http.ResponseWriter,r *http.Request){
  if !auth(r,s.Token){jsonResponse(w,401,map[string]string{"error":"unauthorized"});return}
  key:=r.Header.Get("Idempotency-Key");if key==""||len(key)>128{jsonResponse(w,400,map[string]string{"error":"idempotency_key_required"});return}
  r.Body=http.MaxBytesReader(w,r.Body,65536);d:=json.NewDecoder(r.Body);d.DisallowUnknownFields();var p Request
  if err:=d.Decode(&p);err!=nil{jsonResponse(w,400,map[string]string{"error":"invalid_request"});return};if d.Decode(new(any))!=io.EOF{jsonResponse(w,400,map[string]string{"error":"trailing_json"});return}
  tr:=UUID();w.Header().Set("X-Trace-ID",tr);args:=[]any{s.Tenant,s.Site,key,tr};var query string
  switch r.PathValue("action"){
  case "receive":if p.Status==""{p.Status="available"};query="SELECT vita.receive_stock($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";args=append(args,p.LPN,p.SKU,p.Lot,p.UOM,p.Quantity,p.Status)
  case "order":query="SELECT vita.create_order($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";args=append(args,p.Reference,p.SLA,p.Cutoff,p.Priority,p.SKU,p.Quantity)
  case "allocate":query="SELECT vita.allocate_stock($1,$2,$3,$4,$5,$6,$7)";args=append(args,p.Line,p.Quantity,p.Strategy)
  case "release":query="SELECT vita.release_verified($1,$2,$3,$4,$5)";args=append(args,p.Line)
  case "ship":query="SELECT vita.ship_verified($1,$2,$3,$4,$5)";args=append(args,p.Line)
  case "transfer":query="SELECT vita.transfer_stock($1,$2,$3,$4,$5,$6,$7,$8)";args=append(args,p.Balance,p.TargetLPN,p.Quantity,p.Status)
  case "count-open":query="SELECT vita.open_count($1,$2,$3,$4,$5)";args=append(args,p.Balance)
  case "count-reconcile":query="SELECT vita.reconcile_count($1,$2,$3,$4,$5,$6)";args=append(args,p.Count,p.Observed)
  case "count-cancel":query="SELECT vita.cancel_count($1,$2,$3,$4,$5)";args=append(args,p.Count)
  default:jsonResponse(w,404,map[string]string{"error":"unknown_action"});return}
  start:=time.Now();ctx,c:=context.WithTimeout(r.Context(),15*time.Second);defer c();var raw []byte
  err:=s.DB.QueryRow(ctx,query,args...).Scan(&raw);Trace(s.Mode,r.PathValue("action"),tr,start,err)
  if err!=nil{log.Printf("wms action=%s trace=%s rejected: %v",r.PathValue("action"),tr,err);jsonResponse(w,409,map[string]string{"error":"transaction_rejected","trace_id":tr});return}
  w.Header().Set("Content-Type","application/json");_,_=w.Write(raw)
 })
 return mux
}
func (s *Service) prefix()string{return "vita."+s.Tenant+"."+s.Site+"."}
func (s *Service) relay(ctx context.Context)error{
 rows,err:=s.DB.Query(ctx,`SELECT event_id::text,subject,trace_id::text,lpn_id::text,task_id::text,payload,created_at,lease_token::text FROM vita.claim_outbox($1,$2,20,45)`,s.Tenant,s.Site);if err!=nil{return err}
 type item struct{e contracts.Envelope;token string};var list []item
 for rows.Next(){var id,typ,tr,tok string;var lp,task *string;var raw []byte;var at time.Time;if err=rows.Scan(&id,&typ,&tr,&lp,&task,&raw,&at,&tok);err!=nil{rows.Close();return err};e:=contracts.Envelope{Version:1,EventID:contracts.UUID(id),TenantID:contracts.UUID(s.Tenant),SiteID:contracts.UUID(s.Site),TraceID:contracts.UUID(tr),Type:contracts.EventType(typ),OccurredAt:at,IdempotencyKey:id,Payload:raw};if lp!=nil{x:=contracts.UUID(*lp);e.LPNID=&x};if task!=nil{x:=contracts.UUID(*task);e.TaskID=&x};list=append(list,item{e,tok})}
 err=rows.Err();rows.Close();if err!=nil{return err}
 for _,x:=range list{start:=time.Now();sub,e:=x.e.Subject();if e==nil{data,_:=json.Marshal(x.e);m:=nats.NewMsg(sub);m.Data=data;m.Header.Set("Nats-Msg-Id",string(x.e.EventID));_,e=s.JS.PublishMsg(m,nats.Context(ctx))};Trace(s.Mode,"publish",string(x.e.TraceID),start,e);var ok bool
 if e!=nil{err=s.DB.QueryRow(ctx,"SELECT vita.nack_outbox($1,$2,$3,$4,$5)",s.Tenant,s.Site,x.e.EventID,x.token,e.Error()).Scan(&ok)}else{err=s.DB.QueryRow(ctx,"SELECT vita.ack_outbox($1,$2,$3,$4)",s.Tenant,s.Site,x.e.EventID,x.token).Scan(&ok)};if err!=nil{return err}}
 return nil
}
func (s *Service) consume(ctx context.Context,suffix,name string,fn func(context.Context,contracts.Envelope)error)error{
 durable:=name+"-"+strings.ReplaceAll(s.Tenant+s.Site,"-","")
 sub,err:=s.JS.PullSubscribe(s.prefix()+suffix,durable,nats.BindStream("VITA"),nats.ManualAck(),nats.AckWait(30*time.Second),nats.MaxDeliver(20));if err!=nil{return err}
 for ctx.Err()==nil{msgs,err:=sub.Fetch(1,nats.MaxWait(time.Second));if errors.Is(err,nats.ErrTimeout){continue};if err!=nil{return err};for _,m:=range msgs{e,err:=contracts.Decode(m.Data);if err!=nil||string(e.TenantID)!=s.Tenant||string(e.SiteID)!=s.Site{_ =m.Term();continue};subject,err:=e.Subject();if err!=nil||subject!=m.Subject{_ =m.Term();continue};start:=time.Now();err=fn(ctx,e);Trace(s.Mode,name,string(e.TraceID),start,err);if err!=nil{log.Printf("consumer %s: %v",name,err);_=m.NakWithDelay(time.Second)}else{_=m.AckSync()}}};return ctx.Err()
}
func (s *Service) reserve(ctx context.Context,e contracts.Envelope)error{var p contracts.StockPayload;if err:=json.Unmarshal(e.Payload,&p);err!=nil{return err};var n int;return s.DB.QueryRow(ctx,"SELECT vita.wes_ingest($1,$2,$3,$4,$5)",s.Tenant,s.Site,e.EventID,e.TraceID,p.BalanceID).Scan(&n)}
func (s *Service) result(ctx context.Context,e contracts.Envelope)error{var p contracts.EquipmentResultPayload;if err:=json.Unmarshal(e.Payload,&p);err!=nil{return err};var ok bool;return s.DB.QueryRow(ctx,"SELECT vita.wes_result($1,$2,$3,$4,$5)",s.Tenant,s.Site,e.EventID,*e.TaskID,p.Code).Scan(&ok)}
func (s *Service) command(ctx context.Context,e contracts.Envelope)error{var p contracts.EquipmentCommandPayload;if err:=json.Unmarshal(e.Payload,&p);err!=nil{return err};var ok bool;return s.DB.QueryRow(ctx,"SELECT vita.wcs_ingest($1,$2,$3,$4,$5,$6,$7,$8)",s.Tenant,s.Site,e.EventID,e.TraceID,*e.TaskID,*e.LPNID,p.CommandID,p.Destination).Scan(&ok)}
type Claim struct {Job string `json:"job_id"`;Trace string `json:"trace_id"`;Edge string `json:"edge_id"`;Equipment string `json:"equipment_id"`;Sequence int `json:"sequence"`;Token string `json:"lease_token"`;Destination string `json:"destination"`}
func(s *Service)step(ctx context.Context)error{
 var raw []byte;err:=s.DB.QueryRow(ctx,"SELECT vita.wcs_claim($1,$2,15)",s.Tenant,s.Site).Scan(&raw);if err!=nil||len(raw)==0||string(raw)=="null"{return err};var p Claim;if err=json.Unmarshal(raw,&p);err!=nil{return err};start:=time.Now()
 data,_:=json.Marshal(map[string]any{"key":fmt.Sprintf("%s/%d/%s",p.Job,p.Sequence,p.Edge),"equipment_id":p.Equipment,"destination":p.Destination})
 call,c:=context.WithTimeout(ctx,3*time.Second);defer c();req,err:=http.NewRequestWithContext(call,"POST",s.SimURL+"/execute",strings.NewReader(string(data)));code:="TIMEOUT"
 if err==nil{req.Header.Set("Content-Type","application/json");resp,e:=http.DefaultClient.Do(req);if e==nil{var reply struct{Code string `json:"code"`};if resp.StatusCode==200&&json.NewDecoder(io.LimitReader(resp.Body,1024)).Decode(&reply)==nil{code=reply.Code};resp.Body.Close()}}
 switch code{case "ACK","JAMMED","TIMEOUT","SENSOR","OFFLINE":default:code="TIMEOUT"}
 var ok bool;err=s.DB.QueryRow(ctx,"SELECT vita.wcs_result($1,$2,$3,$4,$5)",s.Tenant,s.Site,p.Job,p.Token,code).Scan(&ok);Trace(s.Mode,"equipment",p.Trace,start,err);return err
}
func loop(ctx context.Context,delay time.Duration,f func(context.Context)error)error{for ctx.Err()==nil{if err:=f(ctx);err!=nil{log.Printf("work: %v",err)};select{case <-ctx.Done():return ctx.Err();case <-time.After(delay):}};return ctx.Err()}
func(s *Service)Run(ctx context.Context)error{
 switch s.Mode{
 case "relay":return loop(ctx,200*time.Millisecond,s.relay)
 case "wes":
  strategy:=os.Getenv("VITA_PICK_STRATEGY");if strategy==""{strategy="cluster"};if strategy!="batch"&&strategy!="zone"&&strategy!="cluster"{return errors.New("invalid VITA_PICK_STRATEGY")}
  errc:=make(chan error,3);go func(){errc<-s.consume(ctx,"wms.stock.reserve.v1","reserve",s.reserve)}();go func(){errc<-s.consume(ctx,"wcs.command.ack.v1","ack",s.result)}();go func(){errc<-s.consume(ctx,"wcs.command.nack.v1","nack",s.result)}()
  go func(){_ =loop(ctx,time.Second,func(c context.Context)error{var n int;return s.DB.QueryRow(c,"SELECT vita.wes_plan($1,$2,100,$3)",s.Tenant,s.Site,strategy).Scan(&n)})}();return <-errc
 case "wcs":
  errc:=make(chan error,1);go func(){errc<-s.consume(ctx,"wcs.command.requested.v1","command",s.command)}();go func(){_=loop(ctx,100*time.Millisecond,s.step)}();return <-errc
 default:return errors.New("unknown worker mode")
 }
}
