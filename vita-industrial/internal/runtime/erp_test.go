package runtime
import("testing";"crypto/hmac")
func TestSignature(t *testing.T){a:=sign("test","123","key",[]byte("body"));b:=sign("test","123","key",[]byte("other"));if hmac.Equal([]byte(a),[]byte(b)){t.Fatal("body not bound")};if a==sign("test","124","key",[]byte("body")){t.Fatal("timestamp not bound")}}
