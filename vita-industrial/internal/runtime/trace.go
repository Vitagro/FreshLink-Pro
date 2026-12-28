package runtime
import("bytes";"encoding/json";"fmt";"net/http";"os";"strings";"time")
type span struct{TraceId string `json:"traceId"`; SpanId string `json:"spanId"`;Name string `json:"name"`;Kind int `json:"kind"`;Start string `json:"startTimeUnixNano"`;End string `json:"endTimeUnixNano"`;Status map[string]int `json:"status"`}
type observation struct{service string;s span;ms float64;failed bool}
var observations=make(chan observation,1024)
func sendOTLP(c *http.Client,url string,p any){b,e:=json.Marshal(p);if e!=nil{return};r,e:=c.Post(url,"application/json",bytes.NewReader(b));if e==nil{r.Body.Close()}}
func attr(k,v string)map[string]any{return map[string]any{"key":k,"value":map[string]string{"stringValue":v}}}
func init(){go func(){c:=http.Client{Timeout:time.Second};for x:=range observations{
 u:=strings.TrimRight(os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT"),"/");if u==""{continue}
 resource:=map[string]any{"attributes":[]any{attr("service.name",x.service)}};scope:=map[string]string{"name":"vita-industrial"}
 sendOTLP(&c,u+"/v1/traces",map[string]any{"resourceSpans":[]any{map[string]any{"resource":resource,"scopeSpans":[]any{map[string]any{"scope":scope,"spans":[]span{x.s}}}}}})
 bounds:=[]float64{1,5,10,25,50,100,250,500,1000,5000,15000};buckets:=make([]string,len(bounds)+1);for i:=range buckets{buckets[i]="0"};i:=0;for i<len(bounds)&&x.ms>bounds[i]{i++};buckets[i]="1";outcome:="ok";if x.failed{outcome="error"}
 point:=map[string]any{"attributes":[]any{attr("operation",x.s.Name),attr("outcome",outcome)},"startTimeUnixNano":x.s.Start,"timeUnixNano":x.s.End,"count":"1","sum":x.ms,"explicitBounds":bounds,"bucketCounts":buckets}
 metric:=map[string]any{"name":"vita.operation.duration","unit":"ms","histogram":map[string]any{"aggregationTemporality":1,"dataPoints":[]any{point}}}
 sendOTLP(&c,u+"/v1/metrics",map[string]any{"resourceMetrics":[]any{map[string]any{"resource":resource,"scopeMetrics":[]any{map[string]any{"scope":scope,"metrics":[]any{metric}}}}}})
}}()}
func Trace(service,name,trace string,start time.Time,err error){code:=1;if err!=nil{code=2};end:=time.Now();x:=span{strings.ReplaceAll(trace,"-",""),strings.ReplaceAll(UUID(),"-","")[:16],name,1,fmt.Sprint(start.UnixNano()),fmt.Sprint(end.UnixNano()),map[string]int{"code":code}};select{case observations<-observation{service,x,float64(end.Sub(start).Microseconds())/1000,err!=nil}:default:}}
