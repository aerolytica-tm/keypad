using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
namespace KeyPadApp;

/// Shows the window's pages and answers its requests. Only this PC can reach it, and only with this run's secret.
sealed class Server
{
    readonly HttpListener http = new();
    readonly string secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)), origin, host;
    readonly Func<string, JsonElement, Task<object?>> answer;
    readonly string? practice;
    readonly SemaphoreSlim sending = new(1, 1);
    WebSocket? page;
    public bool PageOpen => page?.State == WebSocketState.Open;
    public string Address => $"{origin}/?k={secret}";

    public Server(Func<string, JsonElement, Task<object?>> answer, string? practice)
    {
        this.answer = answer; this.practice = practice;
        var probe = new TcpListener(IPAddress.Loopback, 0); probe.Start(); int port = ((IPEndPoint)probe.LocalEndpoint).Port; probe.Stop();
        host = $"localhost:{port}"; origin = "http://" + host;
        http.Prefixes.Add(origin + "/"); http.Start();
        _ = Task.Run(Loop);
    }

    async Task Loop() { while (true) { var c = await http.GetContextAsync(); _ = Task.Run(async () => { try { await Handle(c); } catch { try { c.Response.Abort(); } catch { } } }); } }

    bool Known(string? s) => s != null && CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(s), Encoding.ASCII.GetBytes(secret));

    async Task Handle(HttpListenerContext c)
    {
        var (q, r) = (c.Request, c.Response);
        if (q.UserHostName != host || !IPAddress.IsLoopback(q.RemoteEndPoint.Address)) { r.StatusCode = 403; r.Close(); return; }
        if (q.IsWebSocketRequest)
        {
            if (q.Headers["Origin"] != origin || !Known(q.QueryString["k"])) { r.StatusCode = 403; r.Close(); return; }
            await Talk((await c.AcceptWebSocketAsync(null)).WebSocket); return;
        }
        var name = q.Url!.AbsolutePath.TrimStart('/'); if (name == "") name = "index.html";
        if (name == "index.html" && !Known(q.QueryString["k"])) { r.StatusCode = 403; r.Close(); return; }
        Stream? s = practice != null && name is "practice.js" or "practice.wasm" ? OpenPractice(name) : typeof(Server).Assembly.GetManifestResourceStream(name);
        if (s == null) { r.StatusCode = 404; r.Close(); return; }
        using (s)
        {
            r.ContentType = Path.GetExtension(name) switch { ".html" => "text/html; charset=utf-8", ".js" => "text/javascript; charset=utf-8", ".ico" => "image/x-icon", ".wasm" => "application/wasm", _ => "application/octet-stream" };
            r.Headers["Cache-Control"] = "no-store"; r.Headers["X-Content-Type-Options"] = "nosniff"; r.Headers["Referrer-Policy"] = "no-referrer";
            r.Headers["Content-Security-Policy"] = $"default-src 'none'; script-src 'self'{(practice != null ? " 'wasm-unsafe-eval'" : "")}; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self' ws://{host}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
            r.ContentLength64 = s.Length; await s.CopyToAsync(r.OutputStream);
        }
        r.Close();
    }
    Stream? OpenPractice(string name) => practice == null ? null : File.OpenRead(name == "practice.js" ? Path.Combine(practice, "program", "practice", name) : Path.Combine(practice, "firmware", "keypad.test.wasm"));

    async Task Talk(WebSocket ws)
    {
        var old = page; page = ws; if (old?.State == WebSocketState.Open) old.Abort();
        var buf = new byte[1 << 16]; var all = new MemoryStream();
        try
        {
            while (ws.State == WebSocketState.Open)
            {
                var m = await ws.ReceiveAsync(buf, default);
                if (m.MessageType == WebSocketMessageType.Close) { await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, default); break; }
                all.Write(buf, 0, m.Count); if (all.Length > 20_000_000) break;
                if (!m.EndOfMessage) continue;
                var ask = JsonDocument.Parse(all.ToArray()).RootElement; all.SetLength(0);
                _ = Task.Run(async () =>
                {
                    var id = ask.GetProperty("id").GetInt32();
                    try { await Send(ws, new { id, value = await answer(ask.GetProperty("op").GetString()!, ask) }); }
                    catch (Exception e) { await Send(ws, new { id, error = e.Message }); }
                });
            }
        }
        catch (WebSocketException) { }
        finally { if (page == ws) page = null; ws.Dispose(); }
    }

    async Task Send(WebSocket ws, object o)
    {
        await sending.WaitAsync();
        try { if (ws.State == WebSocketState.Open) await ws.SendAsync(JsonSerializer.SerializeToUtf8Bytes(o), WebSocketMessageType.Text, true, default); }
        catch { } finally { sending.Release(); }
    }
    public void Tell(object o) { if (page is { } ws) _ = Send(ws, o); }
}
