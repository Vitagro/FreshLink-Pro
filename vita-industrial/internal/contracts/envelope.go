// Package contracts contains the transport contract shared by independently deployed services.
package contracts

import (
 "bytes"
 "encoding/json"
 "errors"
 "fmt"
 "io"
 "regexp"
 "strings"
 "time"
)

type UUID string
type EventType string
const (
 StockReceive EventType = "vita.wms.stock.receive.v1"
 StockReserve EventType = "vita.wms.stock.reserve.v1"
 StockRelease EventType = "vita.wms.stock.release.v1"
 StockShip EventType = "vita.wms.stock.ship.v1"
 StockCount EventType = "vita.wms.stock.count.v1"
 StockTransferOut EventType = "vita.wms.stock.transfer_out.v1"
 StockTransferIn EventType = "vita.wms.stock.transfer_in.v1"
 MissionScheduled EventType = "vita.wes.mission.scheduled.v1"
 EquipmentCommand EventType = "vita.wcs.command.requested.v1"
 EquipmentAck EventType = "vita.wcs.command.ack.v1"
 EquipmentNack EventType = "vita.wcs.command.nack.v1"
)
var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
var keyPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$`)
func (u UUID) valid() bool { return uuidPattern.MatchString(string(u)) && u != "00000000-0000-0000-0000-000000000000" }

type Envelope struct {
 Version int `json:"version"`
 EventID UUID `json:"event_id"`
 TenantID UUID `json:"tenant_id"`
 SiteID UUID `json:"site_id"`
 TraceID UUID `json:"trace_id"`
 LPNID *UUID `json:"lpn_id,omitempty"`
 TaskID *UUID `json:"task_id,omitempty"`
 IdempotencyKey string `json:"idempotency_key"`
 Type EventType `json:"type"`
 OccurredAt time.Time `json:"occurred_at"`
 Payload json.RawMessage `json:"payload"`
}
func (e Envelope) Validate() error {
 if e.Version != 1 || !e.EventID.valid() || !e.TenantID.valid() || !e.SiteID.valid() || !e.TraceID.valid() || e.OccurredAt.IsZero() || !keyPattern.MatchString(e.IdempotencyKey) { return errors.New("invalid envelope identity/version") }
 if e.LPNID != nil && !(*e.LPNID).valid() || e.TaskID != nil && !(*e.TaskID).valid() { return errors.New("invalid correlation UUID") }
 raw:=bytes.TrimSpace(e.Payload)
 if len(raw)==0 || len(raw)>65536 || raw[0]!='{' || !json.Valid(raw) { return errors.New("invalid payload object") }
 switch e.Type {
 case StockReceive,StockReserve,StockRelease,StockShip,StockCount,StockTransferOut,StockTransferIn:
  if e.LPNID==nil { return errors.New("stock event requires lpn_id") }
  var p StockPayload
  if err:=requiredFields(raw,"balance_id","sku_id","lot_id","lpn_id","on_hand","reserved","version","delta_on_hand","delta_reserved");err!=nil{return err}
  if err:=decodeStrict(raw,&p);err!=nil{return err}
  if !p.BalanceID.valid() || !p.SKUID.valid() || !p.LotID.valid() || p.LPNID!=*e.LPNID || p.OnHand<0 || p.Reserved<0 || p.Reserved>p.OnHand || p.OnHand>1_000_000_000_000 || p.Version<1 || (p.DeltaOnHand==0 && p.DeltaReserved==0) {return errors.New("invalid stock payload")}
 case MissionScheduled:
  if e.LPNID==nil || e.TaskID==nil {return errors.New("mission requires task_id and lpn_id")}
  var p MissionPayload
  if err:=requiredFields(raw,"mission_id","zone_id","destination","units","priority","deadline");err!=nil{return err}
  if err:=decodeStrict(raw,&p);err!=nil{return err}
  if !p.MissionID.valid() || p.MissionID!=*e.TaskID || !p.ZoneID.valid() || !keyPattern.MatchString(p.Destination) || p.Units<1 || p.Units>1_000_000_000_000 || p.Deadline.IsZero(){return errors.New("invalid mission payload")}
 case EquipmentCommand:
  if e.LPNID==nil || e.TaskID==nil {return errors.New("command requires task_id and lpn_id")}
  var p EquipmentCommandPayload
  if err:=requiredFields(raw,"command_id","equipment_id","operation","destination","attempt","deadline");err!=nil{return err}
  if err:=decodeStrict(raw,&p);err!=nil{return err}
  if !p.CommandID.valid() || !p.EquipmentID.valid() || !keyPattern.MatchString(p.Destination) || p.Attempt<1 || p.Attempt>10 || p.Deadline.IsZero(){return errors.New("invalid equipment command payload")}
  switch p.Operation {case "route","move","sort","lift","print","scan": default:return errors.New("unsupported equipment operation")}
 case EquipmentAck,EquipmentNack:
  if e.LPNID==nil || e.TaskID==nil {return errors.New("result requires task_id and lpn_id")}
  var p EquipmentResultPayload
  if err:=requiredFields(raw,"command_id","equipment_id","attempt","code");err!=nil{return err}
  if err:=decodeStrict(raw,&p);err!=nil{return err}
  if !p.CommandID.valid() || !p.EquipmentID.valid() || p.Attempt<1 || p.Attempt>10 || !keyPattern.MatchString(p.Code){return errors.New("invalid equipment result payload")}
  if e.Type==EquipmentAck && p.Code!="ACK" || e.Type==EquipmentNack && p.Code=="ACK" {return errors.New("inconsistent acknowledgement")}
 default: return fmt.Errorf("unsupported event type %q",e.Type)
 }
 return nil
}
type StockPayload struct {
 BalanceID UUID `json:"balance_id"`
 SKUID UUID `json:"sku_id"`
 LotID UUID `json:"lot_id"`
 LPNID UUID `json:"lpn_id"`
 OnHand int64 `json:"on_hand"`
 Reserved int64 `json:"reserved"`
 Version int64 `json:"version"`
 DeltaOnHand int64 `json:"delta_on_hand"`
 DeltaReserved int64 `json:"delta_reserved"`
}
type MissionPayload struct {
 MissionID UUID `json:"mission_id"`
 ZoneID UUID `json:"zone_id"`
 Destination string `json:"destination"`
 Units int64 `json:"units"`
 Priority int32 `json:"priority"`
 Deadline time.Time `json:"deadline"`
}
type EquipmentCommandPayload struct {
 CommandID UUID `json:"command_id"`
 EquipmentID UUID `json:"equipment_id"`
 Operation string `json:"operation"`
 Destination string `json:"destination"`
 Attempt int `json:"attempt"`
 Deadline time.Time `json:"deadline"`
}
type EquipmentResultPayload struct {
 CommandID UUID `json:"command_id"`
 EquipmentID UUID `json:"equipment_id"`
 Attempt int `json:"attempt"`
 Code string `json:"code"`
}
func requiredFields(raw []byte,names ...string) error {
 var fields map[string]json.RawMessage
 if err:=json.Unmarshal(raw,&fields);err!=nil{return err}
 for _,name:=range names {v,ok:=fields[name];if !ok || bytes.Equal(bytes.TrimSpace(v),[]byte("null")) {return fmt.Errorf("missing required field %q",name)}}
 return nil
}
func decodeStrict(raw []byte,dst any) error {
 d:=json.NewDecoder(bytes.NewReader(raw)); d.DisallowUnknownFields()
 if err:=d.Decode(dst);err!=nil{return err}
 if err:=d.Decode(new(any));err!=io.EOF{return errors.New("trailing JSON content")}
 return nil
}
func Decode(data []byte) (Envelope,error) {
 var e Envelope
 if len(data)>131072 {return e,errors.New("envelope too large")}
 if err:=requiredFields(data,"version","event_id","tenant_id","site_id","trace_id","idempotency_key","type","occurred_at","payload");err!=nil{return e,err}
 if err:=decodeStrict(data,&e);err!=nil{return e,err}
 return e,e.Validate()
}
// NATS subject is tenant/site scoped; consumers must derive it from a verified envelope,
// not from arbitrary user input. JetStream dedup uses the event UUID.
func (e Envelope) Subject() (string,error) {
 if err:=e.Validate();err!=nil{return "",err}
 return "vita."+string(e.TenantID)+"."+string(e.SiteID)+"."+strings.TrimPrefix(string(e.Type),"vita."),nil
}
