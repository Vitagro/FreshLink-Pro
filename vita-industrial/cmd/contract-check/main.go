package main
import (
 "fmt"
 "io"
 "os"
 "vita-industrial/internal/contracts"
)
func main(){
 b,err:=io.ReadAll(io.LimitReader(os.Stdin,131073));if err!=nil{fmt.Fprintln(os.Stderr,err);os.Exit(1)}
 e,err:=contracts.Decode(b);if err!=nil{fmt.Fprintln(os.Stderr,err);os.Exit(1)}
 subject,err:=e.Subject();if err!=nil{fmt.Fprintln(os.Stderr,err);os.Exit(1)}
 fmt.Println(subject)
}
