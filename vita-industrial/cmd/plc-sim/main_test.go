package main
import("net/http/httptest";"strings";"testing";"path/filepath";"encoding/json";"os")
func TestDurableACKAndFault(t *testing.T){s:=&store{file:filepath.Join(t.TempDir(),"state.json"),Receipts:map[string]receipt{},Faults:map[string]string{"A":"JAMMED"}}
 requestBody:=`{"key":"job/0/A","equipment_id":"A","destination":"DOCK"}`
 w:=httptest.NewRecorder();s.execute(w,httptest.NewRequest("POST","/execute",strings.NewReader(requestBody)));var q receipt;if json.Unmarshal(w.Body.Bytes(),&q)!=nil||q.Code!="JAMMED"{t.Fatal(w.Body.String())}
 s.Faults["A"]="ACK";w=httptest.NewRecorder();s.execute(w,httptest.NewRequest("POST","/execute",strings.NewReader(requestBody)));if json.Unmarshal(w.Body.Bytes(),&q)!=nil||q.Code!="ACK"{t.Fatal(w.Body.String())}
 b,e:=os.ReadFile(s.file);if e!=nil{t.Fatal(e)};restarted:=&store{file:s.file};if json.Unmarshal(b,restarted)!=nil{t.Fatal("bad state")};restarted.Faults["A"]="OFFLINE"
 w=httptest.NewRecorder();restarted.execute(w,httptest.NewRequest("POST","/execute",strings.NewReader(requestBody)));if json.Unmarshal(w.Body.Bytes(),&q)!=nil||q.Code!="ACK"{t.Fatal("replay failed")}
}
