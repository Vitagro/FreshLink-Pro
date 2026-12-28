package contracts
import (
 "encoding/json"
 "testing"
 "time"
)
func TestEnvelope(t *testing.T) {
 id:=UUID("12345678-1234-1234-1234-123456789abc")
 p,_:=json.Marshal(StockPayload{BalanceID:id,SKUID:id,LotID:id,LPNID:id,OnHand:10,Reserved:2,Version:1,DeltaOnHand:10})
 e:=Envelope{Version:1,EventID:id,TenantID:id,SiteID:id,TraceID:id,LPNID:&id,IdempotencyKey:"receipt/1",Type:StockReceive,OccurredAt:time.Now(),Payload:p}
 raw,_:=json.Marshal(e); got,err:=Decode(raw);if err!=nil{t.Fatal(err)}
 if _,err=got.Subject();err!=nil{t.Fatal(err)}
 got.LPNID=nil;if got.Validate()==nil{t.Fatal("missing LPN accepted")}
 got=e;got.Version=2;if got.Validate()==nil{t.Fatal("unknown version accepted")}
 got=e;got.Payload=json.RawMessage(`{"on_hand":1,"reserved":3}`);if got.Validate()==nil{t.Fatal("invalid stock accepted")}
}
func TestEquipmentContract(t *testing.T){
 id:=UUID("12345678-1234-1234-1234-123456789abc")
 p,_:=json.Marshal(EquipmentCommandPayload{CommandID:id,EquipmentID:id,Operation:"route",Destination:"DOCK-04",Attempt:1,Deadline:time.Now().Add(time.Minute)})
 e:=Envelope{Version:1,EventID:id,TenantID:id,SiteID:id,TraceID:id,LPNID:&id,TaskID:&id,IdempotencyKey:"task/1",Type:EquipmentCommand,OccurredAt:time.Now(),Payload:p}
 if err:=e.Validate();err!=nil{t.Fatal(err)}
 p,_=json.Marshal(EquipmentResultPayload{CommandID:id,EquipmentID:id,Attempt:1,Code:"JAMMED"})
 e.Type=EquipmentNack;e.Payload=p;if err:=e.Validate();err!=nil{t.Fatal(err)}
 e.Type=EquipmentAck;if e.Validate()==nil{t.Fatal("NACK accepted as ACK")}
}
