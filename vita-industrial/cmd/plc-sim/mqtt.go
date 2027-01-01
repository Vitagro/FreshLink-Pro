package main
import("bytes";"encoding/binary";"encoding/json";"io";"net";"os";"time")
func mqttString(s string)[]byte{var h [2]byte;binary.BigEndian.PutUint16(h[:],uint16(len(s)));return append(h[:],[]byte(s)...)}
func mqttPacket(kind byte,payload []byte)[]byte{out:=[]byte{kind};n:=len(payload);for{x:=byte(n%128);n/=128;if n>0{x|=128};out=append(out,x);if n==0{break}};return append(out,payload...)}
// Best-effort QoS0 telemetry; never used as hardware acknowledgement.
func mqttTelemetry(v receipt){addr:=os.Getenv("SIM_MQTT_ADDR");if addr==""{return};c,e:=net.DialTimeout("tcp",addr,time.Second);if e!=nil{return};defer c.Close();_=c.SetDeadline(time.Now().Add(time.Second));p:=append(mqttString("MQTT"),4,2,0,10);p=append(p,mqttString("vita-sim-"+v.Request.Equipment)...);if _,e=io.Copy(c,bytes.NewReader(mqttPacket(0x10,p)));e!=nil{return};var ack [4]byte;if _,e=io.ReadFull(c,ack[:]);e!=nil||ack[0]!=0x20||ack[3]!=0{return};body,_:=json.Marshal(v);p=append(mqttString("vita/sim/equipment/"+v.Request.Equipment),body...);_,_=io.Copy(c,bytes.NewReader(mqttPacket(0x30,p)));_,_=c.Write([]byte{0xe0,0})}
