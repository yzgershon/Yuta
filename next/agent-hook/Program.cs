using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;
// No decision on timeout/disconnect: the provider continues its normal approval flow.
try {
    string Arg(string name) { var i=Array.IndexOf(args,name); return i>=0 && i+1<args.Length?args[i+1]:""; }
    var provider=Arg("--provider"); if(provider!="claude"&&provider!="codex")return;
    var connection=JsonNode.Parse(await File.ReadAllTextAsync(Arg("--connection")))!;
    var address=new Uri(connection["url"]!.GetValue<string>());
    if(address.Scheme!="http"||address.Host!="127.0.0.1"||address.AbsolutePath!="/hook"||address.UserInfo.Length>0||address.Query.Length>0||address.Fragment.Length>0)return;
    var input=new StringBuilder();var chars=new char[4096];int read;
    while((read=await Console.In.ReadAsync(chars))>0){input.Append(chars,0,read);if(input.Length>240000)return;}
    var body=new JsonObject{["provider"]=provider,["event"]=JsonNode.Parse(input.ToString())};
    using var client=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseProxy=false}){Timeout=TimeSpan.FromSeconds(118)};
    client.DefaultRequestHeaders.Add("X-Notch-Token",connection["token"]!.GetValue<string>());
    using var response=await client.PostAsync(address,new StringContent(body.ToJsonString(),Encoding.UTF8,"application/json"));
    if(!response.IsSuccessStatusCode)return;var output=await response.Content.ReadAsStringAsync();
    if(output.Length<250000&&JsonNode.Parse(output) is JsonObject obj&&obj.Count>0)Console.WriteLine(output);
}catch { /* Never auto-approve or block a provider because the notch is unavailable. */ }
