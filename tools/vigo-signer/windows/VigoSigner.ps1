# Vigo Signer - Local USB Token Digital Signing Agent for Windows (.NET Framework 4.8)
# Zero dependencies on Windows 10/11. Works with VNPT-CA, Viettel-CA, BkavCA, MISA, FPT-CA, EasyCA, NewCA, FastCA...
# Listens ONLY on http://127.0.0.1:17890/ and enforces strict Origin allowlist.

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$csharpCode = @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.Pkcs;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace VigoSigner
{
    public static class Server
    {
        private static readonly HashSet<string> AllowedOrigins = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "https://htx.vigogroup.vn",
            "https://admin.vigogroup.vn",
            "https://admin.vigodev.online",
            "https://vigo-htx.pages.dev",
            "https://vigo-admin.pages.dev",
            "http://localhost:9002",
            "http://localhost:3000",
            "http://127.0.0.1:9002",
            "http://127.0.0.1:3000"
        };

        private static readonly Regex MstRegex = new Regex(
            @"(?:MST|TAXID|VATVN|VN-MST)[:\s-]+(\d{10}(?:-\d{3})?)\b",
            RegexOptions.IgnoreCase | RegexOptions.Compiled
        );

        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer
        {
            MaxJsonLength = 32 * 1024 * 1024
        };

        public static void Run(int port)
        {
            var listener = new HttpListener();
            string prefix = "http://127.0.0.1:" + port + "/";
            listener.Prefixes.Add(prefix);
            listener.Start();

            Console.ForegroundColor = ConsoleColor.Green;
            Console.WriteLine("============================================================");
            Console.WriteLine("  VIGO SIGNER v1.0.0 - Cong cu ky so USB Token cho HTX");
            Console.WriteLine("  Dang lang nghe tai: " + prefix);
            Console.WriteLine("============================================================");
            Console.ResetColor();
            Console.WriteLine("Giu cua so nay mo trong luc ky so tren https://htx.vigogroup.vn");
            Console.WriteLine("Nhan Ctrl+C hoac dong cua so nay de tat Vigo Signer.");
            Console.WriteLine("");

            while (listener.IsListening)
            {
                HttpListenerContext ctx = null;
                try
                {
                    ctx = listener.GetContext();
                    HandleRequest(ctx);
                }
                catch (HttpListenerException)
                {
                    break;
                }
                catch (Exception ex)
                {
                    Console.ForegroundColor = ConsoleColor.Red;
                    Console.WriteLine("[ERR] " + ex.Message);
                    Console.ResetColor();
                    if (ctx != null)
                    {
                        try { WriteJson(ctx.Response, 500, new { ok = false, message = ex.Message }); }
                        catch { }
                    }
                }
            }
        }

        private static bool IsOriginAllowed(string origin)
        {
            if (string.IsNullOrEmpty(origin)) return true; // direct local curl / health probe
            return AllowedOrigins.Contains(origin);
        }

        private static void ApplyCors(HttpListenerRequest req, HttpListenerResponse res, string origin)
        {
            if (!string.IsNullOrEmpty(origin) && AllowedOrigins.Contains(origin))
            {
                res.Headers["Access-Control-Allow-Origin"] = origin;
                res.Headers["Vary"] = "Origin";
            }
            res.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
            res.Headers["Access-Control-Allow-Headers"] = "Content-Type";
            res.Headers["Access-Control-Allow-Private-Network"] = "true";
            res.Headers["Cache-Control"] = "no-store";
        }

        private static void HandleRequest(HttpListenerContext ctx)
        {
            var req = ctx.Request;
            var res = ctx.Response;
            string origin = req.Headers["Origin"];

            if (!IsOriginAllowed(origin))
            {
                WriteJson(res, 403, new { ok = false, message = "Origin not allowed: " + origin });
                return;
            }

            ApplyCors(req, res, origin);

            if (string.Equals(req.HttpMethod, "OPTIONS", StringComparison.OrdinalIgnoreCase))
            {
                res.StatusCode = 204;
                res.Close();
                return;
            }

            string path = (req.Url != null ? req.Url.AbsolutePath : "/").TrimEnd('/');
            if (string.IsNullOrEmpty(path)) path = "/";

            if (req.HttpMethod == "GET" && (path == "/" || path == "/health"))
            {
                WriteJson(res, 200, new
                {
                    ok = true,
                    app = "vigo-signer",
                    version = "1.0.0",
                    platform = "windows"
                });
                return;
            }

            if (req.HttpMethod == "GET" && path == "/certificates")
            {
                var certs = ListSigningCertificates();
                Console.WriteLine("[" + DateTime.Now.ToString("HH:mm:ss") + "] GET /certificates -> " + certs.Count + " chung thu");
                WriteJson(res, 200, new { ok = true, certificates = certs });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/sign-cms")
            {
                HandleSignCms(req, res);
                return;
            }

            WriteJson(res, 404, new { ok = false, message = "Not found" });
        }

        private static string ExtractTaxCode(string subject)
        {
            if (string.IsNullOrEmpty(subject)) return null;
            var m = MstRegex.Match(subject);
            return m.Success ? m.Groups[1].Value : null;
        }

        private static List<Dictionary<string, object>> ListSigningCertificates()
        {
            var list = new List<Dictionary<string, object>>();
            var now = DateTime.UtcNow;

            using (var store = new X509Store(StoreName.My, StoreLocation.CurrentUser))
            {
                store.Open(OpenFlags.ReadOnly | OpenFlags.OpenExistingOnly);
                foreach (var cert in store.Certificates)
                {
                    try
                    {
                        if (!cert.HasPrivateKey) continue;

                        string cn = cert.GetNameInfo(X509NameType.SimpleName, false);
                        if (string.IsNullOrEmpty(cn)) cn = cert.Subject;
                        string issuer = cert.GetNameInfo(X509NameType.SimpleName, true);
                        if (string.IsNullOrEmpty(issuer)) issuer = cert.Issuer;
                        string taxCode = ExtractTaxCode(cert.Subject);
                        bool isExpired = now > cert.NotAfter.ToUniversalTime();
                        bool isNotYetValid = now < cert.NotBefore.ToUniversalTime();

                        list.Add(new Dictionary<string, object>
                        {
                            { "thumbprint", cert.Thumbprint },
                            { "subject", cert.Subject },
                            { "cn", cn },
                            { "issuer", issuer },
                            { "serialNumber", cert.SerialNumber },
                            { "taxCode", taxCode },
                            { "validFrom", cert.NotBefore.ToUniversalTime().ToString("o") },
                            { "validTo", cert.NotAfter.ToUniversalTime().ToString("o") },
                            { "isExpired", isExpired },
                            { "isNotYetValid", isNotYetValid },
                            { "certBase64", Convert.ToBase64String(cert.RawData) }
                        });
                    }
                    catch
                    {
                        // Bo qua chung thu loi trong store
                    }
                }
            }

            // Uu tien chung thu con han & co MST len dau danh sach
            list.Sort((a, b) =>
            {
                bool aExp = (bool)a["isExpired"] || (bool)a["isNotYetValid"];
                bool bExp = (bool)b["isExpired"] || (bool)b["isNotYetValid"];
                if (aExp != bExp) return aExp ? 1 : -1;
                bool aMst = a["taxCode"] != null;
                bool bMst = b["taxCode"] != null;
                if (aMst != bMst) return aMst ? -1 : 1;
                return string.Compare(
                    Convert.ToString(a["cn"]),
                    Convert.ToString(b["cn"]),
                    StringComparison.OrdinalIgnoreCase
                );
            });

            return list;
        }

        private static void HandleSignCms(HttpListenerRequest req, HttpListenerResponse res)
        {
            if (req.ContentLength64 > 25 * 1024 * 1024)
            {
                WriteJson(res, 413, new { ok = false, message = "Payload qua lon (toi da 25MB)." });
                return;
            }

            string body;
            using (var reader = new StreamReader(req.InputStream, Encoding.UTF8))
            {
                body = reader.ReadToEnd();
            }

            Dictionary<string, object> payload;
            try
            {
                payload = Json.Deserialize<Dictionary<string, object>>(body);
            }
            catch
            {
                WriteJson(res, 400, new { ok = false, message = "Du lieu JSON khong hop le." });
                return;
            }

            string thumbprint = payload != null && payload.ContainsKey("thumbprint")
                ? Convert.ToString(payload["thumbprint"]).Trim()
                : "";
            string dataBase64 = payload != null && payload.ContainsKey("dataBase64")
                ? Convert.ToString(payload["dataBase64"]).Trim()
                : "";

            if (string.IsNullOrEmpty(thumbprint) || string.IsNullOrEmpty(dataBase64))
            {
                WriteJson(res, 400, new { ok = false, message = "Thieu thumbprint chung thu so hoac du lieu can ky." });
                return;
            }

            byte[] dataBytes;
            try
            {
                dataBytes = Convert.FromBase64String(dataBase64);
            }
            catch
            {
                WriteJson(res, 400, new { ok = false, message = "dataBase64 khong dung dinh dang base64." });
                return;
            }

            X509Certificate2 targetCert = null;
            using (var store = new X509Store(StoreName.My, StoreLocation.CurrentUser))
            {
                store.Open(OpenFlags.ReadOnly | OpenFlags.OpenExistingOnly);
                var found = store.Certificates.Find(X509FindType.FindByThumbprint, thumbprint, false);
                if (found.Count > 0)
                {
                    targetCert = found[0];
                }
            }

            if (targetCert == null || !targetCert.HasPrivateKey)
            {
                WriteJson(res, 404, new
                {
                    ok = false,
                    message = "Khong tim thay chung thu so USB Token tuong ung. Vui long kiem tra lai USB Token da cam chac chua."
                });
                return;
            }

            Console.WriteLine("[" + DateTime.Now.ToString("HH:mm:ss") + "] POST /sign-cms -> dang ky voi " + targetCert.GetNameInfo(X509NameType.SimpleName, false) + " (cho nhap PIN USB Token)...");

            try
            {
                var content = new ContentInfo(dataBytes);
                var signedCms = new SignedCms(content, true);
                var signer = new CmsSigner(SubjectIdentifierType.IssuerAndSerialNumber, targetCert);
                signer.DigestAlgorithm = new Oid("2.16.840.1.101.3.4.2.1"); // SHA-256
                signer.IncludeOption = X509IncludeOption.ExcludeRoot;
                signer.SignedAttributes.Add(new Pkcs9SigningTime(DateTime.UtcNow));

                // silent = false de driver USB Token bat hop thoai nhap ma PIN chinh hang
                signedCms.ComputeSignature(signer, false);
                byte[] pkcs7Bytes = signedCms.Encode();

                Console.ForegroundColor = ConsoleColor.Green;
                Console.WriteLine("[" + DateTime.Now.ToString("HH:mm:ss") + "] Ky so thanh cong (" + pkcs7Bytes.Length + " bytes PKCS#7).");
                Console.ResetColor();

                WriteJson(res, 200, new
                {
                    ok = true,
                    pkcs7Base64 = Convert.ToBase64String(pkcs7Bytes),
                    certBase64 = Convert.ToBase64String(targetCert.RawData)
                });
            }
            catch (CryptographicException cex)
            {
                Console.ForegroundColor = ConsoleColor.Yellow;
                Console.WriteLine("[" + DateTime.Now.ToString("HH:mm:ss") + "] Ky so bi huy hoac loi USB Token: " + cex.Message);
                Console.ResetColor();
                WriteJson(res, 400, new
                {
                    ok = false,
                    message = "Khong the ky bang USB Token (co the ban da huy nhap ma PIN, sai PIN hoac rut USB Token): " + cex.Message
                });
            }
        }

        private static void WriteJson(HttpListenerResponse res, int statusCode, object payload)
        {
            string json = Json.Serialize(payload);
            byte[] buf = Encoding.UTF8.GetBytes(json);
            res.StatusCode = statusCode;
            res.ContentType = "application/json; charset=utf-8";
            res.ContentLength64 = buf.Length;
            res.OutputStream.Write(buf, 0, buf.Length);
            res.Close();
        }
    }
}
'@

Add-Type -TypeDefinition $csharpCode -ReferencedAssemblies @('System.Security', 'System.Web.Extensions')
[VigoSigner.Server]::Run(17890)
