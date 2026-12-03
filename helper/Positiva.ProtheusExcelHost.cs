using System;
using System.Collections;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Reflection;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Xml.Linq;

public static class PositivaProtheusExcelHost
{
    private const string DefaultWorkbookPath = "C:\\Users\\Alexandre Mallorca\\OneDrive - Positiva Administradora de Benef\u00edcios Ltda\\Documentos\\Financeiro\\Comiss\u00f5es (Interno).xlsx";
    private const string DefaultSoomarDirectory = "C:\\Users\\Alexandre Mallorca\\OneDrive - Positiva Administradora de Benef\u00edcios Ltda\\Documentos\\Financeiro\\Outros e POP's\\Soomar";
    private const string DefaultJorgeDirectory = "C:\\Users\\Alexandre Mallorca\\OneDrive - Positiva Administradora de Benef\u00edcios Ltda\\Documentos\\Financeiro\\Outros e POP's\\Arquivos para Automacao\\Reembolso Plano jorge";
    private const string DefaultIssCorretoraDirectory = "C:\\Users\\Alexandre Mallorca\\OneDrive - Positiva Administradora de Benef\u00edcios Ltda\\Documentos\\Financeiro\\Outros e POP's\\Arquivos para Automacao\\ISS Corretora";
    private const string DefaultSantanderDirectory = "C:\\Users\\Alexandre Mallorca\\OneDrive - Positiva Administradora de Benef\u00edcios Ltda\\Documentos\\Financeiro\\Outros e POP's\\Arquivos para Automacao\\Concilia\u00e7\u00e3o";
    private const string DefaultSantanderAdmDirectory = "C:\\Users\\Alexandre Mallorca\\OneDrive - Positiva Administradora de Benef\u00edcios Ltda\\" + "\u00c1rea de Trabalho\\";
    private static readonly XNamespace SpreadsheetNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

    private sealed class ExportRow
    {
        public string Name;
        public long PrimaryCents;
        public long AdditionalCents;
        public long Additional2Cents;
        public string Status;
    }

    private sealed class Layout
    {
        public string EntryName;
        public XDocument Document;
        public int HeaderRow;
        public int NameCol;
        public int DateCol;
        public int TotalCol;
        public int PrimaryCol;
        public int AdditionalCol;
        public int Additional2Col;
        public int DataStartRow;
        public int DataEndRow;
        public int LastRow;
    }

    private sealed class FormulaSnapshot
    {
        public string CellRef;
        public string FormulaXml;
    }

    [STAThread]
    public static int Main(string[] args)
    {
        try
        {
            Dictionary<string, object> request = ReadNativeMessage();
            Dictionary<string, object> response = Process(request);
            WriteNativeMessage(response);
            return 0;
        }
        catch (Exception ex)
        {
            try
            {
                WriteNativeMessage(new Dictionary<string, object>
                {
                    { "ok", false },
                    { "error", ex.Message },
                    { "detail", ex.ToString() }
                });
            }
            catch { }
            return 1;
        }
    }

    // CF_HDROP: copia o arquivo real (como Ctrl+C no Explorador), nao seu texto.
    private static Dictionary<string, object> CopyErrorLogFile(Dictionary<string, object> request)
    {
        string name = GetString(request, "fileName");
        if (string.IsNullOrEmpty(name) || !Regex.IsMatch(name, @"\AProtheus_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_[A-F0-9]{4}\.log\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant))
            throw new InvalidOperationException("Nome de LOG invalido.");
        string directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), @"Documents\Projetos TI\ProtheusAutomations\Logs");
        string path = Path.Combine(directory, name);
        if (!File.Exists(Path.Combine(directory, ".positiva-protheus-logs")) || !File.Exists(path))
            throw new FileNotFoundException("LOG nao encontrado na pasta autorizada.", path);
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new InvalidOperationException("LOG nao pode ser um link.");
        var files = new System.Collections.Specialized.StringCollection();
        files.Add(path);
        var data = new System.Windows.Forms.DataObject();
        data.SetFileDropList(files);
        // Mantem o arquivo real e inclui texto para destinos que nao aceitam CF_HDROP.
        if (new FileInfo(path).Length <= 2 * 1024 * 1024)
            data.SetData(System.Windows.Forms.DataFormats.UnicodeText, File.ReadAllText(path, Encoding.UTF8));
        System.Windows.Forms.Clipboard.SetDataObject(data, true, 10, 150);
        var copied = System.Windows.Forms.Clipboard.GetFileDropList();
        if (!copied.Contains(path))
            throw new InvalidOperationException("O Windows nao confirmou a copia do arquivo LOG.");
        return new Dictionary<string, object> { { "ok", true }, { "fileName", name } };
    }

    private static Dictionary<string, object> Process(Dictionary<string, object> request)
    {
        string action = GetString(request, "action");
        if (string.Equals(action, "copyErrorLogFile", StringComparison.OrdinalIgnoreCase))
            return CopyErrorLogFile(request);
        if (string.Equals(action, "prepareMonthlyStatementDestination", StringComparison.OrdinalIgnoreCase))
            return PrepareMonthlyStatementDestination(request);
        if (string.Equals(action, "saveMonthlyStatementPrintPreview", StringComparison.OrdinalIgnoreCase))
            return SaveMonthlyStatementPrintPreview(request);
        if (string.Equals(action, "readSoomarExpenses", StringComparison.OrdinalIgnoreCase))
            return ReadSoomarExpenses(request);
        if (string.Equals(action, "readJorgeReimbursementPdf", StringComparison.OrdinalIgnoreCase))
            return ReadJorgeReimbursementPdf(request);
        if (string.Equals(action, "readIssCorretoraPdf", StringComparison.OrdinalIgnoreCase))
            return ReadIssCorretoraPdf(request);
        if (string.Equals(action, "readIssCorretoraCsvSources", StringComparison.OrdinalIgnoreCase))
            return ReadIssCorretoraCsvSources(request);
        if (string.Equals(action, "readSantanderPayments", StringComparison.OrdinalIgnoreCase))
            return ReadSantanderPayments(request);
        if (string.Equals(action, "readSantanderBankStatement", StringComparison.OrdinalIgnoreCase))
            return ReadSantanderBankStatement(request);

        if (!string.Equals(action, "syncInternalCommissions", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Ação nativa desconhecida: " + action);

        string workbookPath = GetString(request, "workbookPath");
        if (string.IsNullOrWhiteSpace(workbookPath)) workbookPath = DefaultWorkbookPath;
        if (!File.Exists(workbookPath)) throw new FileNotFoundException("Arquivo principal de comissões não encontrado.", workbookPath);

        DateTime paymentDate;
        string dateText = GetString(request, "date");
        if (!DateTime.TryParseExact(dateText, "dd/MM/yyyy", CultureInfo.GetCultureInfo("pt-BR"), DateTimeStyles.None, out paymentDate))
            throw new InvalidOperationException("Data de referência inválida recebida da extensão: " + dateText);

        List<ExportRow> rows = ParseRows(request);
        if (rows.Count == 0) throw new InvalidOperationException("Nenhuma comissão interna foi recebida para atualização.");

        return SyncInternalCommissionsOpenXml(workbookPath, paymentDate, rows);
    }

    // Relatorios Protheus — fluxo de impressao do Microsoft Edge (Windows).
    // Este helper age somente no dialogo de IMPRESSAO PDF e no Salvar Como do Edge.
    // Nunca substitui arquivo existente e nao altera o resto da extensao.
    private static readonly string MonthlyStatementRoot =
        "C:\\Users\\Alexandre Mallorca\\OneDrive - Positiva Administradora de Benefícios Ltda\\Documentos\\Financeiro\\Fechamento\\Extratos Tânia";
    private sealed class MonthlyStatementTarget
    {
        public DateTime Month;
        public string Environment;
        public string Directory;
        public string Path;
        public string FileName;
    }

    private static MonthlyStatementTarget ResolveMonthlyStatementTarget(Dictionary<string, object> request)
    {
        string environment = GetString(request, "environment").Trim().ToLowerInvariant();
        if (environment != "corretora" && environment != "administradora")
            throw new InvalidOperationException("Extrato mensal: somente ADM/COR são permitidos.");
        string month = GetString(request, "month").Trim();
        DateTime parsed;
        if (!DateTime.TryParseExact(month, "MM/yyyy", CultureInfo.InvariantCulture,
            DateTimeStyles.None, out parsed) ||
            parsed.ToString("MM/yyyy", CultureInfo.InvariantCulture) != month)
            throw new InvalidOperationException("Competência inválida; esperado MM/AAAA.");
        string company = environment == "corretora" ? "Corretora" : "Administradora";
        string name = parsed.ToString("MMMM", CultureInfo.GetCultureInfo("pt-BR"));
        name = char.ToUpper(name[0], CultureInfo.GetCultureInfo("pt-BR")) + name.Substring(1);
        string companyRoot = Path.Combine(MonthlyStatementRoot, company);
        if (!Directory.Exists(companyRoot))
            throw new DirectoryNotFoundException("Pasta principal da " + company + " não encontrada: " + companyRoot);
        string periodFolder = parsed.ToString("MM", CultureInfo.InvariantCulture) + " - Extrato de " + name;
        string directory = Path.Combine(companyRoot, periodFolder);
        string fileName = "Positiva " + company + "_" + name + "_Santander_Siga.pdf";
        return new MonthlyStatementTarget {
            Month = parsed, Environment = environment, Directory = directory,
            FileName = fileName, Path = Path.Combine(directory, fileName)
        };
    }

    private static Dictionary<string, object> PrepareMonthlyStatementDestination(Dictionary<string, object> request)
    {
        var target = ResolveMonthlyStatementTarget(request);
        Directory.CreateDirectory(target.Directory);
        if (File.Exists(target.Path))
            throw new IOException("O extrato mensal já existe; não será substituído: " + target.Path);
        return new Dictionary<string, object> {
            { "ok", true }, { "directory", target.Directory }, { "fileName", target.FileName },
            { "path", target.Path }, { "created", Directory.Exists(target.Directory) }
        };
    }

    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr handle, StringBuilder text, int maxCount);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr handle, out uint processId);

    private static bool EdgeForeground(IntPtr hwnd, bool allowSaveAs)
    {
        if (hwnd == IntPtr.Zero) return false;
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        try {
            string proc = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant();
            if (proc != "msedge" && proc != "chrome") return false;
        } catch { return false; }
        var caption = new StringBuilder(512);
        GetWindowText(hwnd, caption, caption.Capacity);
        string name = caption.ToString().Trim();
        if (allowSaveAs && (name.IndexOf("Salvar como", StringComparison.OrdinalIgnoreCase) >= 0 ||
            name.IndexOf("Save As", StringComparison.OrdinalIgnoreCase) >= 0)) return true;
        return name.IndexOf("TOTVS", StringComparison.OrdinalIgnoreCase) >= 0 ||
            name.IndexOf("Protheus", StringComparison.OrdinalIgnoreCase) >= 0 ||
            name.IndexOf("Imprimir", StringComparison.OrdinalIgnoreCase) >= 0 ||
            name.IndexOf("Print", StringComparison.OrdinalIgnoreCase) >= 0;
    }

    // Microsoft UI Automation via reflection: no compile-time dependence on
    // UIAutomationClient/UIAutomationTypes/WindowsBase (not always in the CSC search path).
    // The native accessibility APIs are still used when available on Windows.
    private static Type UiaType(string fullName, string assemblyName)
    {
        try {
            Type type = Type.GetType(fullName + ", " + assemblyName, false);
            if (type != null) return type;
            var windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            var gac = Path.Combine(windows, "Microsoft.NET", "assembly", "GAC_MSIL", assemblyName);
            if (Directory.Exists(gac)) {
                foreach (string folder in Directory.GetDirectories(gac)) {
                    string path = Path.Combine(folder, assemblyName + ".dll");
                    if (!File.Exists(path)) continue;
                    try {
                        var loaded = Assembly.LoadFrom(path).GetType(fullName, false);
                        if (loaded != null) return loaded;
                    } catch { }
                }
            }
            string refs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                "Reference Assemblies", "Microsoft", "Framework", ".NETFramework");
            if (Directory.Exists(refs)) {
                foreach (string folder in Directory.GetDirectories(refs, "v4*")) {
                    string path = Path.Combine(folder, assemblyName + ".dll");
                    if (!File.Exists(path)) continue;
                    try {
                        var loaded = Assembly.LoadFrom(path).GetType(fullName, false);
                        if (loaded != null) return loaded;
                    } catch { }
                }
            }
        } catch { }
        return null;
    }

    private static object UiaStaticMember(Type owner, string name)
    {
        if (owner == null) return null;
        try {
            FieldInfo f = owner.GetField(name, BindingFlags.Public | BindingFlags.Static);
            if (f != null) return f.GetValue(null);
            PropertyInfo p = owner.GetProperty(name, BindingFlags.Public | BindingFlags.Static);
            return p == null ? null : p.GetValue(null, null);
        } catch { return null; }
    }

    private static object UiaProperty(object instance, string name)
    {
        if (instance == null) return null;
        try {
            PropertyInfo p = instance.GetType().GetProperty(name, BindingFlags.Public | BindingFlags.Instance);
            return p == null ? null : p.GetValue(instance, null);
        } catch { return null; }
    }

    private static object UiaFromHandle(IntPtr hwnd)
    {
        var type = UiaType("System.Windows.Automation.AutomationElement", "UIAutomationClient");
        if (type == null) return null;
        try {
            MethodInfo method = type.GetMethod("FromHandle", new Type[]{ typeof(IntPtr) });
            return method == null ? null : method.Invoke(null, new object[]{ hwnd });
        } catch { return null; }
    }

    private static object[] ElementsByType(object root, string kind)
    {
        if (root == null) return new object[0];
        try {
            var scopeType = UiaType("System.Windows.Automation.TreeScope", "UIAutomationTypes");
            var controlType = UiaType("System.Windows.Automation.ControlType", "UIAutomationTypes");
            var propertyCondition = UiaType("System.Windows.Automation.PropertyCondition", "UIAutomationClient");
            var elementType = UiaType("System.Windows.Automation.AutomationElement", "UIAutomationClient");
            if (scopeType == null || controlType == null || propertyCondition == null || elementType == null)
                return new object[0];
            object ct = UiaStaticMember(controlType, kind);
            object key = UiaStaticMember(elementType, "ControlTypeProperty");
            if (ct == null || key == null) return new object[0];
            ConstructorInfo ctor = propertyCondition.GetConstructors()
                .FirstOrDefault(c => c.GetParameters().Length == 2);
            if (ctor == null) return new object[0];
            object condition = ctor.Invoke(new object[]{ key, ct });
            object descendants = Enum.Parse(scopeType, "Descendants");
            MethodInfo find = root.GetType().GetMethods().FirstOrDefault(m =>
                m.Name == "FindAll" && m.GetParameters().Length == 2);
            if (find == null) return new object[0];
            var result = new List<object>();
            IEnumerable elements = find.Invoke(root, new object[]{ descendants, condition }) as IEnumerable;
            if (elements != null) foreach (object item in elements) if (item != null) result.Add(item);
            return result.ToArray();
        } catch { return new object[0]; }
    }

    private static string AccessibleName(object e)
    {
        object current = UiaProperty(e, "Current");
        return Convert.ToString(UiaProperty(current, "Name") ?? "", CultureInfo.InvariantCulture);
    }
    private static string AccessibleId(object e)
    {
        object current = UiaProperty(e, "Current");
        return Convert.ToString(UiaProperty(current, "AutomationId") ?? "", CultureInfo.InvariantCulture);
    }
    private static object UiaPattern(object element, string patternName)
    {
        if (element == null) return null;
        try {
            var patternType = UiaType("System.Windows.Automation." + patternName, "UIAutomationClient");
            object patternId = UiaStaticMember(patternType, "Pattern");
            if (patternId == null) return null;
            MethodInfo method = element.GetType().GetMethods().FirstOrDefault(m =>
                m.Name == "TryGetCurrentPattern" && m.GetParameters().Length == 2);
            if (method == null) return null;
            object[] parameters = new object[]{ patternId, null };
            if (!(bool)method.Invoke(element, parameters)) return null;
            return parameters[1];
        } catch { return null; }
    }
    private static bool InvokeUia(object button)
    {
        try {
            object pattern = UiaPattern(button, "InvokePattern");
            if (pattern == null) return false;
            pattern.GetType().GetMethod("Invoke", Type.EmptyTypes).Invoke(pattern, null);
            return true;
        } catch { return false; }
    }
    private static string AccessibleValue(object element)
    {
        object pattern = UiaPattern(element, "ValuePattern");
        object current = UiaProperty(pattern, "Current");
        return Convert.ToString(UiaProperty(current, "Value") ?? "", CultureInfo.InvariantCulture);
    }
    private static bool SetUiaValue(object element, string value)
    {
        try {
            object pattern = UiaPattern(element, "ValuePattern");
            if (pattern == null) return false;
            MethodInfo method = pattern.GetType().GetMethod("SetValue", new Type[]{ typeof(string) });
            if (method == null) return false;
            method.Invoke(pattern, new object[]{ value });
            return true;
        } catch { return false; }
    }

    private static bool IsEdgePrintPreview(object root)
    {
        // Do not click 'Salvar' in arbitrary ERP screens.
        var all = new List<object>();
        all.AddRange(ElementsByType(root, "ComboBox"));
        all.AddRange(ElementsByType(root, "Text"));
        all.AddRange(ElementsByType(root, "ListItem"));
        all.AddRange(ElementsByType(root, "Edit"));
        return all.Any(e => {
            string t = AccessibleName(e) + " " + AccessibleValue(e);
            return t.IndexOf("Salvar como PDF", StringComparison.OrdinalIgnoreCase) >= 0 ||
                t.IndexOf("Save as PDF", StringComparison.OrdinalIgnoreCase) >= 0;
        });
    }

    private static bool TryClickPrintPreviewSave()
    {
        IntPtr hwnd = GetForegroundWindow();
        if (!EdgeForeground(hwnd, false)) return false;
        object root = UiaFromHandle(hwnd);
        if (root == null || !IsEdgePrintPreview(root)) return false;
        var buttons = ElementsByType(root, "Button").Where(e => {
            string name = AccessibleName(e).Trim();
            return string.Equals(name, "Salvar", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "Save", StringComparison.OrdinalIgnoreCase);
        }).ToArray();
        if (buttons.Length != 1) return false;
        return InvokeUia(buttons[0]);
    }

    private static bool IsPrintOutputDialogTitle(string title)
    {
        string name = (title ?? "").Trim();
        return string.Equals(name, "Save Print Output As", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "Salvar saída de impressão como", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "Salvar saída da impressão como", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsWindowsPdfSaveDialog(IntPtr hwnd)
    {
        if (hwnd == IntPtr.Zero) return false;
        var caption = new StringBuilder(512);
        GetWindowText(hwnd, caption, caption.Capacity);
        if (!IsPrintOutputDialogTitle(caption.ToString())) return false;
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        try {
            string proc = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant();
            return new string[] { "msedge", "chrome", "msedgewebview2", "splwow64", "printisolationhost",
                "spoolsv", "printfilterpipelinesvc", "rundll32" }.Contains(proc);
        } catch { return false; }
    }

    private static object ForegroundSaveAsDialog(bool allowWindowsPdf, bool allowEdgeSaveAs)
    {
        IntPtr hwnd = GetForegroundWindow();
        if (allowWindowsPdf && IsWindowsPdfSaveDialog(hwnd)) return UiaFromHandle(hwnd);
        if (!allowEdgeSaveAs || !EdgeForeground(hwnd, true)) return null;
        object e = UiaFromHandle(hwnd);
        string name = AccessibleName(e);
        if (!string.Equals(name.Trim(), "Salvar como", StringComparison.OrdinalIgnoreCase) &&
            !string.Equals(name.Trim(), "Save As", StringComparison.OrdinalIgnoreCase)) return null;
        return e;
    }

    private static bool FillSaveAsAndSubmit(object dialog, string targetPath, bool allowWindowsPdf, bool allowEdgeSaveAs)
    {
        var edits = ElementsByType(dialog, "Edit");
        var matches = edits.Where(e => AccessibleId(e) == "1001").ToArray();
        if (matches.Length != 1) {
            matches = edits.Where(e => {
                string n = AccessibleName(e);
                return n.IndexOf("Nome do arquivo", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    n.IndexOf("File name", StringComparison.OrdinalIgnoreCase) >= 0;
            }).ToArray();
        }
        if (matches.Length != 1) return false;
        IntPtr original = GetForegroundWindow();
        if (ForegroundSaveAsDialog(allowWindowsPdf, allowEdgeSaveAs) == null) return false;
        if (!SetUiaValue(matches[0], targetPath)) return false;
        Thread.Sleep(350);
        if (GetForegroundWindow() != original || ForegroundSaveAsDialog(allowWindowsPdf, allowEdgeSaveAs) == null) return false;
        if (!string.Equals(AccessibleValue(matches[0]), targetPath, StringComparison.OrdinalIgnoreCase)) return false;
        if (File.Exists(targetPath)) return false;
        var save = ElementsByType(dialog, "Button").Where(e => {
            string n = AccessibleName(e).Trim();
            return string.Equals(n, "Salvar", StringComparison.OrdinalIgnoreCase) ||
                   string.Equals(n, "Save", StringComparison.OrdinalIgnoreCase);
        }).ToArray();
        if (save.Length != 1) return false;
        return InvokeUia(save[0]);
    }

    private static bool ValidMonthlyPdf(string path, out long size)
    {
        size=0;
        try {
            using (var f = new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite)) {
                size=f.Length;
                if (size < 1000) return false;
                var magic=new byte[5];
                if (f.Read(magic,0,5)!=5) return false;
                return Encoding.ASCII.GetString(magic)=="%PDF-";
            }
        } catch { return false; }
    }

    private static Dictionary<string, object> SaveMonthlyStatementPrintPreview(Dictionary<string, object> request)
    {
        var target = ResolveMonthlyStatementTarget(request);
        if (!Directory.Exists(target.Directory))
            throw new DirectoryNotFoundException("Pasta mensal não foi preparada: " + target.Directory);
        if (File.Exists(target.Path))
            throw new IOException("Extrato já existe; nenhuma substituição permitida: " + target.Path);

        string printer = GetString(request, "printer").Trim();
        bool windowsPdf = Regex.IsMatch(printer, @"^Microsoft (Print to PDF|Imprimir em PDF|Impress[aã]o em PDF)$", RegexOptions.IgnoreCase);
        bool edgePdf = Regex.IsMatch(printer, @"^(Salvar como PDF|Save as PDF)$", RegexOptions.IgnoreCase);
        if (!windowsPdf && !edgePdf) throw new InvalidOperationException("Impressora PDF não confirmada.");
        // A impressora Microsoft gera o dialogo de saida do Windows, sem
        // necessariamente passar pelo preview do navegador. Nunca enviar teclas globais.
        if (ForegroundSaveAsDialog(windowsPdf, true) != null)
            throw new InvalidOperationException("Já existe uma janela de salvamento aberta; feche-a antes de repetir a rotina.");
        bool previewSaved = false;
        object dialog = null;
        var clock = Stopwatch.StartNew();
        while (clock.ElapsedMilliseconds < 35000) {
            dialog = ForegroundSaveAsDialog(windowsPdf, previewSaved || edgePdf);
            if (dialog != null) break;
            if (!previewSaved && TryClickPrintPreviewSave()) { previewSaved = true; clock.Restart(); }
            Thread.Sleep(500);
        }
        if (dialog == null)
            throw new InvalidOperationException("O clique final não abriu um diálogo PDF reconhecido do Windows/Edge. " +
                "Confira a impressora selecionada e salve manualmente em: " + target.Path);
        if (!FillSaveAsAndSubmit(dialog, target.Path, windowsPdf, previewSaved || edgePdf))
            throw new InvalidOperationException("O campo Nome do arquivo não pôde ser preenchido com segurança. " +
                "Salve manualmente em: " + target.Path);
        clock.Restart();
        int stable=0;long last=0,size=0;
        while(clock.ElapsedMilliseconds<45000) {
            if(ValidMonthlyPdf(target.Path,out size)) {
                stable=size==last?stable+1:0;
                if(stable>=3)return new Dictionary<string,object> {
                    { "ok",true },{ "path",target.Path },{ "directory",target.Directory },
                    { "fileName",target.FileName },{ "size",size }
                };
                last=size;
            }
            Thread.Sleep(700);
        }
        throw new InvalidOperationException("O PDF não foi confirmado na pasta após salvar. Confira: " + target.Path);
    }

    private static Dictionary<string, object> ReadJorgeReimbursementPdf(Dictionary<string, object> request)
    {
        string period = GetString(request, "period").Trim();
        if (period.Length == 0) period = DateTime.Now.ToString("yyyyMM", CultureInfo.InvariantCulture);
        if (!Regex.IsMatch(period, @"^\d{6}$"))
            throw new InvalidOperationException("Período do Reembolso Plano Jorge inválido. Esperado AAAAMM: " + period);

        string directory = GetString(request, "directory").Trim();
        if (directory.Length == 0) directory = DefaultJorgeDirectory;
        string month = period.Substring(4, 2);
        string fileName = month + ".pdf";
        string pdfPath = Path.Combine(directory, fileName);
        if (!File.Exists(pdfPath))
            throw new FileNotFoundException("PDF do Reembolso Plano Jorge não encontrado: " + pdfPath, pdfPath);

        byte[] bytes = File.ReadAllBytes(pdfPath);
        if (bytes == null || bytes.Length == 0)
            throw new InvalidDataException("PDF do Reembolso Plano Jorge está vazio: " + pdfPath);

        return new Dictionary<string, object>
        {
            { "ok", true },
            { "period", period },
            { "pdfPath", pdfPath },
            { "pdfName", fileName },
            { "pdfBase64", Convert.ToBase64String(bytes) },
            { "reader", "direct-bytes" }
        };
    }

    private static Dictionary<string, object> ReadIssCorretoraPdf(Dictionary<string, object> request)
    {
        string requestedPeriod = GetString(request, "period").Trim();
        if (requestedPeriod.Length > 0 && !Regex.IsMatch(requestedPeriod, @"^\d{6}$"))
            throw new InvalidOperationException("Período do ISS Corretora inválido. Esperado AAAAMM: " + requestedPeriod);

        string directory = GetString(request, "directory").Trim();
        if (directory.Length == 0) directory = DefaultIssCorretoraDirectory;
        if (!Directory.Exists(directory))
            throw new DirectoryNotFoundException("Pasta do ISS Corretora não encontrada: " + directory);

        Regex filePattern = new Regex(@"^CORRETORA_(?:GUIA_)?ISS_DAMSP_58345965_(\d{6})\.PDF$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        var candidates = new List<KeyValuePair<string, string>>();
        foreach (string path in Directory.GetFiles(directory, "*.pdf", SearchOption.TopDirectoryOnly))
        {
            string name = Path.GetFileName(path);
            Match match = filePattern.Match(name);
            if (!match.Success) continue;
            string period = match.Groups[1].Value;
            int year, month;
            if (!int.TryParse(period.Substring(0, 4), NumberStyles.None, CultureInfo.InvariantCulture, out year) ||
                !int.TryParse(period.Substring(4, 2), NumberStyles.None, CultureInfo.InvariantCulture, out month) || month < 1 || month > 12) continue;
            if (requestedPeriod.Length > 0 && !string.Equals(period, requestedPeriod, StringComparison.Ordinal)) continue;
            candidates.Add(new KeyValuePair<string, string>(path, period));
        }

        if (candidates.Count == 0)
        {
            string suffix = requestedPeriod.Length > 0 ? " para a competência " + requestedPeriod : "";
            throw new FileNotFoundException("PDF do ISS Corretora não encontrado" + suffix + " em: " + directory);
        }

        string selectedPeriod = requestedPeriod;
        if (selectedPeriod.Length == 0)
            selectedPeriod = candidates.Select(item => item.Value).OrderByDescending(value => value, StringComparer.Ordinal).First();

        List<string> selected = candidates.Where(item => item.Value == selectedPeriod).Select(item => item.Key).OrderBy(path => Path.GetFileName(path), StringComparer.OrdinalIgnoreCase).ToList();
        if (selected.Count != 1)
        {
            string names = string.Join(", ", selected.Select(path => Path.GetFileName(path)).ToArray());
            throw new InvalidOperationException("ISS Corretora: mais de um PDF foi encontrado para a competência " + selectedPeriod + ". Arquivos: " + names);
        }

        string pdfPath = selected[0];
        string fileName = Path.GetFileName(pdfPath);
        byte[] bytes = File.ReadAllBytes(pdfPath);
        if (bytes == null || bytes.Length == 0) throw new InvalidDataException("PDF do ISS Corretora está vazio: " + pdfPath);

        return new Dictionary<string, object>
        {
            { "ok", true }, { "period", selectedPeriod }, { "pdfPath", pdfPath }, { "pdfName", fileName },
            { "pdfBase64", Convert.ToBase64String(bytes) }, { "reader", "direct-bytes" }
        };
    }

    private static Dictionary<string, object> ReadIssCorretoraCsvSources(Dictionary<string, object> request)
    {
        string period = GetString(request, "period").Trim();
        if (!Regex.IsMatch(period, @"^\d{6}$")) throw new InvalidOperationException("Período dos CSVs do ISS Corretora inválido. Esperado AAAAMM: " + period);

        int year, month;
        if (!int.TryParse(period.Substring(0, 4), NumberStyles.None, CultureInfo.InvariantCulture, out year) ||
            !int.TryParse(period.Substring(4, 2), NumberStyles.None, CultureInfo.InvariantCulture, out month) || month < 1 || month > 12)
            throw new InvalidOperationException("Competência inválida para os CSVs do ISS Corretora: " + period);

        string directory = GetString(request, "directory").Trim();
        if (directory.Length == 0) directory = DefaultIssCorretoraDirectory;
        if (!Directory.Exists(directory)) throw new DirectoryNotFoundException("Pasta do ISS Corretora não encontrada: " + directory);

        Regex csvPattern = new Regex(@"^(NFSe(?:_E)?)_58345965_(\d{8})_(\d{8})\.csv$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        string nfseEPath = null, nfsePath = null;
        foreach (string path in Directory.GetFiles(directory, "*.csv", SearchOption.TopDirectoryOnly))
        {
            string name = Path.GetFileName(path);
            Match match = csvPattern.Match(name);
            if (!match.Success) continue;
            string startPeriod = match.Groups[2].Value.Substring(0, 6);
            string endPeriod = match.Groups[3].Value.Substring(0, 6);
            if (startPeriod != period || endPeriod != period) continue;

            bool isNfseE = string.Equals(match.Groups[1].Value, "NFSe_E", StringComparison.OrdinalIgnoreCase);
            if (isNfseE)
            {
                if (nfseEPath != null) throw new InvalidOperationException("ISS Corretora: mais de um CSV NFSe_E foi encontrado para a competência " + period + ".");
                nfseEPath = path;
            }
            else
            {
                if (nfsePath != null) throw new InvalidOperationException("ISS Corretora: mais de um CSV NFSe foi encontrado para a competência " + period + ".");
                nfsePath = path;
            }
        }

        if (string.IsNullOrEmpty(nfseEPath)) throw new FileNotFoundException("CSV NFSe_E do ISS Corretora não encontrado para a competência " + period + " em: " + directory);
        if (string.IsNullOrEmpty(nfsePath)) throw new FileNotFoundException("CSV NFSe do ISS Corretora não encontrado para a competência " + period + " em: " + directory);

        string nfseEName = Path.GetFileName(nfseEPath), nfseName = Path.GetFileName(nfsePath);
        Encoding sourceEncoding = Encoding.GetEncoding(1252);
        string nfseEText = File.ReadAllText(nfseEPath, sourceEncoding), nfseText = File.ReadAllText(nfsePath, sourceEncoding);
        if (string.IsNullOrWhiteSpace(nfseEText)) throw new InvalidDataException("CSV NFSe_E do ISS Corretora está vazio: " + nfseEPath);
        if (string.IsNullOrWhiteSpace(nfseText)) throw new InvalidDataException("CSV NFSe do ISS Corretora está vazio: " + nfsePath);

        object[] sources = new object[]
        {
            new Dictionary<string, object> { { "sourceType", "NFSe_E" }, { "fileName", nfseEName }, { "filePath", nfseEPath }, { "csvText", nfseEText } },
            new Dictionary<string, object> { { "sourceType", "NFSe" }, { "fileName", nfseName }, { "filePath", nfsePath }, { "csvText", nfseText } }
        };
        return new Dictionary<string, object> { { "ok", true }, { "period", period }, { "csvSources", sources }, { "reader", "csv-semicolon-windows-1252" } };
    }

    // A leitura do Santander e somente informativa nesta etapa: nao altera XLSX nem o Protheus.
    private sealed class SantanderReport
    {
        public DateTime PaymentDate;
        public int SourceRows;
        public List<Dictionary<string, object>> EffectiveRows;
        public long TotalCents;
    }

    // A data informada na configuração controla AMBOS os arquivos; nunca escolher o último encontrado.
    private static DateTime GetSantanderReferenceDate(Dictionary<string, object> request)
    {
        string value = GetString(request, "date").Trim();
        DateTime date;
        if (!DateTime.TryParseExact(value, "dd/MM/yyyy", CultureInfo.GetCultureInfo("pt-BR"),
            DateTimeStyles.None, out date))
            throw new InvalidOperationException("Conciliação Santander: data inválida. Informe DD/MM/AAAA.");
        return date.Date;
    }

    private static string FindSantanderFileForDate(string directory, DateTime target, bool payments, bool optional, string environment = "COR")
    {
        if (!Directory.Exists(directory))
            throw new DirectoryNotFoundException("Pasta de Conciliação Santander não encontrada: " + directory);
        // O arquivo de pagamentos NUNCA pode ser confundido com o extrato de conta.
        string pattern = payments
            ? @"^Extrato\s+" + Regex.Escape(environment) + @"\s*-\s*(\d{1,2})\s*-\s*Pagamentos\.xlsx$"
            : @"^Extrato\s+" + Regex.Escape(environment) + @"\s*-\s*(\d{1,2})\.xlsx$";
        Regex filenamePattern = new Regex(pattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        var matches = new List<string>();
        foreach (string path in Directory.GetFiles(directory, "*.xlsx", SearchOption.TopDirectoryOnly))
        {
            Match match = filenamePattern.Match(Path.GetFileName(path));
            int day;
            if (match.Success && int.TryParse(match.Groups[1].Value, out day) && day == target.Day)
                matches.Add(path);
        }
        if (matches.Count == 0)
        {
            if (optional) return null;
            throw new FileNotFoundException("Movimento Bancário " + environment + ": arquivo Extrato " + environment + " - " +
                target.Day.ToString(CultureInfo.InvariantCulture) + ".xlsx não encontrado na data " +
                target.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) + " em: " + directory);
        }
        if (matches.Count != 1)
            throw new InvalidOperationException("Santander " + environment + ": existem " + matches.Count +
                " arquivos com o mesmo dia e tipo para " + target.ToString("dd/MM/yyyy") + ". Confira a pasta.");
        string selected = matches[0];
        // A data de criação/modificação no Windows (especialmente OneDrive) muda
        // quando o arquivo é copiado ou sincronizado. Não é a data do extrato.
        // A identidade é conferida pelo tipo/ambiente e dia no nome acima;
        // a data completa (dia, mês e ano) é verificada nas LINHAS DO XLSX
        // em ReadSantanderPayments e ReadSantanderBankStatement antes de usar os dados.
        return selected;
    }

    private static Dictionary<string, object> ReadSantanderPayments(Dictionary<string, object> request)
    {
        string environment = GetString(request, "environment").Trim().ToUpperInvariant();
        if (environment != "COR" && environment != "ADM")
            throw new InvalidOperationException("Conciliação Santander: ambiente inválido.");
        DateTime target = GetSantanderReferenceDate(request);
        string directory = GetString(request, "directory").Trim();
        if (directory.Length == 0) directory = environment == "ADM" ? DefaultSantanderAdmDirectory : DefaultSantanderDirectory;
        string filePath = FindSantanderFileForDate(directory, target, true, true, environment);
        // O layout de pagamentos da ADM é o mesmo A:I, mas nunca lê um arquivo COR.
        // Só procura na pasta secundária quando a principal não tem o dia solicitado.
        if (filePath == null && environment == "ADM" && Directory.Exists(DefaultSantanderDirectory) &&
            !string.Equals(directory, DefaultSantanderDirectory, StringComparison.OrdinalIgnoreCase))
            filePath = FindSantanderFileForDate(DefaultSantanderDirectory, target, true, true, environment);
        if (filePath == null)
            return new Dictionary<string, object> {
                { "ok", true }, { "available", false }, { "environment", environment },
                { "paymentDate", target.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) },
                { "expectedFileName", "Extrato " + environment + " - " + target.Day.ToString(CultureInfo.InvariantCulture) + " - Pagamentos.xlsx" },
                { "effectiveCount", 0 }, { "totalCents", 0 }, { "rows", new object[0] },
                { "reason", "no-payments-file" }
            };
        SantanderReport source = ReadSantanderPaymentsOpenXml(filePath);
        if (source.PaymentDate.Date != target)
            throw new InvalidDataException("Santander " + environment + ": data do arquivo de Pagamentos (" +
                source.PaymentDate.ToString("dd/MM/yyyy") + ") não coincide com " + target.ToString("dd/MM/yyyy") + ".");
        return new Dictionary<string, object>
        {
            { "ok", true }, { "available", true }, { "environment", environment }, { "bank", "Santander" },
            { "fileName", Path.GetFileName(filePath) }, { "filePath", filePath },
            { "paymentDate", source.PaymentDate.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) },
            { "month", source.PaymentDate.ToString("MM/yyyy", CultureInfo.InvariantCulture) },
            { "totalRows", source.SourceRows }, { "effectiveCount", source.EffectiveRows.Count },
            { "ignoredCount", source.SourceRows - source.EffectiveRows.Count },
            { "totalCents", source.TotalCents }, { "rows", source.EffectiveRows.ToArray() },
            { "reader", "openxml-direct-readonly" }
        };
    }

    private static SantanderReport ReadSantanderPaymentsOpenXml(string filePath)
    {
        using (FileStream stream = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Read, false))
        {
            List<string> sharedStrings = ReadSharedStrings(archive);
            var worksheets = archive.Entries.Where(entry =>
                Regex.IsMatch(entry.FullName, @"^xl/worksheets/sheet\d+\.xml$", RegexOptions.IgnoreCase)).ToList();
            SantanderReport found = null;
            foreach (ZipArchiveEntry entry in worksheets)
            {
                XDocument doc = LoadXmlEntry(entry);
                XElement sheetData = doc.Root == null ? null : doc.Root.Element(SpreadsheetNs + "sheetData");
                if (sheetData == null) continue;
                List<XElement> lines = sheetData.Elements(SpreadsheetNs + "row").OrderBy(GetRowNumber).ToList();
                XElement header = lines.FirstOrDefault(line => GetRowNumber(line) == 1);
                if (header == null) continue;
                string[] expected = { "DATA DE PAGAMENTO", "FAVORECIDO", "N. DOCUMENTO", "N. PAGAMENTO", "N. CLIENTE",
                    "VALOR (R$)", "TIPO DE PAGAMENTO", "SITUACAO", "CANAL" };
                bool headerMatches = true;
                for (int column = 1; column <= expected.Length; column++)
                {
                    string value = NormalizeName(GetCellText(FindCell(header, column), sharedStrings))
                        .TrimEnd(':').Trim();
                    if (!string.Equals(value, expected[column - 1], StringComparison.Ordinal))
                    {
                        headerMatches = false;
                        break;
                    }
                }
                if (!headerMatches) continue;
                if (found != null)
                    throw new InvalidDataException("Mais de uma aba com o layout de pagamentos Santander foi encontrada.");

                var report = new SantanderReport { EffectiveRows = new List<Dictionary<string, object>>() };
                DateTime? reportDate = null;
                foreach (XElement line in lines.Where(line => GetRowNumber(line) > 1))
                {
                    int rowNumber = GetRowNumber(line);
                    string rawDate = GetCellText(FindCell(line, 1), sharedStrings).Trim();
                    string beneficiary = GetCellText(FindCell(line, 2), sharedStrings).Trim();
                    string rawAmount = GetCellText(FindCell(line, 6), sharedStrings).Trim();
                    string status = GetCellText(FindCell(line, 8), sharedStrings).Trim();
                    if (rawDate.Length == 0 && beneficiary.Length == 0 && rawAmount.Length == 0 && status.Length == 0)
                        continue;
                    if (rawDate.Length == 0 || beneficiary.Length == 0 || rawAmount.Length == 0 || status.Length == 0)
                        throw new InvalidDataException("Linha " + rowNumber + ": campos essenciais A, B, F ou H vazios.");

                    DateTime date;
                    if (!DateTime.TryParseExact(rawDate, "dd/MM/yyyy", CultureInfo.GetCultureInfo("pt-BR"), DateTimeStyles.None, out date))
                        throw new InvalidDataException("Linha " + rowNumber + ": data inválida no Santander: " + rawDate);
                    if (reportDate.HasValue && reportDate.Value != date)
                        throw new InvalidDataException("O extrato contém dias diferentes: " + reportDate.Value.ToString("dd/MM/yyyy") + " e " + rawDate);
                    reportDate = date;
                    report.SourceRows++;
                    if (!string.Equals(NormalizeName(status), "EFETIVADO", StringComparison.Ordinal))
                        continue;

                    long amount = ParseMoneyCents(rawAmount);
                    if (amount <= 0)
                        throw new InvalidDataException("Linha " + rowNumber + ": pagamento efetivado sem valor válido.");
                    checked { report.TotalCents += amount; }
                    report.EffectiveRows.Add(new Dictionary<string, object>
                    {
                        { "rowNumber", rowNumber },
                        { "paymentDate", rawDate }, { "beneficiary", beneficiary },
                        { "documentNumber", GetCellText(FindCell(line, 3), sharedStrings).Trim() },
                        { "paymentNumber", GetCellText(FindCell(line, 4), sharedStrings).Trim() },
                        { "clientNumber", GetCellText(FindCell(line, 5), sharedStrings).Trim() },
                        { "valueCents", amount },
                        { "paymentType", GetCellText(FindCell(line, 7), sharedStrings).Trim() },
                        { "situation", status },
                        { "channel", GetCellText(FindCell(line, 9), sharedStrings).Trim() }
                    });
                }
                if (!reportDate.HasValue) throw new InvalidDataException("Extrato Santander sem linhas de pagamentos.");
                report.PaymentDate = reportDate.Value;
                found = report;
            }
            if (found == null)
                throw new InvalidDataException("Colunas Santander A:I não encontradas (incluindo Situação na coluna H).");
            return found;
        }
    }

    // EXTRATO DE CONTA COR, não é o arquivo "- Pagamentos": leitura integral sem usar cores.
    private sealed class SantanderBankReport
    {
        public DateTime Date;
        public List<Dictionary<string, object>> Rows = new List<Dictionary<string, object>>();
        public long CreditCents;
        public long DebitCents;
    }

    private static Dictionary<string, object> ReadSantanderBankStatement(Dictionary<string, object> request)
    {
        string environment = GetString(request, "environment").Trim().ToUpperInvariant();
        if (environment != "COR" && environment != "ADM")
            throw new InvalidOperationException("Movimento Bancário: ambiente COR/ADM inválido.");
        DateTime target = GetSantanderReferenceDate(request);
        string directory = GetString(request, "directory").Trim();
        if (directory.Length == 0) directory = environment == "ADM" ? DefaultSantanderAdmDirectory : DefaultSantanderDirectory;
        string path;
        if (environment == "ADM" && GetString(request, "directory").Trim().Length == 0)
        {
            // A macro original ADM procura na Área de Trabalho. Suporta também
            // a pasta financeira compartilhada, sem misturar arquivos COR.
            try { path = FindSantanderFileForDate(directory, target, false, false, environment); }
            catch (FileNotFoundException) {
                path = FindSantanderFileForDate(DefaultSantanderDirectory, target, false, false, environment);
            }
        }
        else path = FindSantanderFileForDate(directory, target, false, false, environment);
        SantanderBankReport report = ReadSantanderBankStatementOpenXml(path);
        if (report.Date.Date != target)
            throw new InvalidDataException("Movimento Bancário " + environment + ": a data dentro do extrato (" +
                report.Date.ToString("dd/MM/yyyy") + ") difere da data selecionada (" +
                target.ToString("dd/MM/yyyy") + ").");
        return new Dictionary<string, object> {
            { "ok", true }, { "available", true }, { "environment", environment }, { "bank", "Santander" },
            { "fileName", Path.GetFileName(path) }, { "filePath", path },
            { "statementDate", report.Date.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) },
            { "totalRows", report.Rows.Count }, { "creditCents", report.CreditCents },
            { "debitCents", report.DebitCents }, { "rows", report.Rows.ToArray() },
            { "reader", "openxml-direct-readonly" }
        };
    }

    private static SantanderBankReport ReadSantanderBankStatementOpenXml(string filePath)
    {
        using (FileStream stream = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Read, false))
        {
            List<string> strings = ReadSharedStrings(archive);
            SantanderBankReport found = null;
            foreach (ZipArchiveEntry entry in archive.Entries.Where(e =>
                Regex.IsMatch(e.FullName, @"^xl/worksheets/sheet\d+\.xml$", RegexOptions.IgnoreCase)))
            {
                XDocument doc = LoadXmlEntry(entry);
                XElement data = doc.Root == null ? null : doc.Root.Element(SpreadsheetNs + "sheetData");
                if (data == null) continue;
                var lines = data.Elements(SpreadsheetNs + "row").OrderBy(GetRowNumber).ToList();
                XElement header = lines.FirstOrDefault(row => GetRowNumber(row) == 3);
                if (header == null) continue;
                string[] expected = { "DATA", "HISTORICO", "DOCUMENTO", "VALOR (R$)", "SALDO (R$)" };
                bool matches = true;
                for (int column = 1; column <= expected.Length; column++)
                {
                    string actual = NormalizeName(GetCellText(FindCell(header, column), strings));
                    if (actual != expected[column-1]) { matches = false; break; }
                }
                if (!matches) continue;
                if (found != null) throw new InvalidDataException("Mais de uma aba com extrato bancário foi identificada.");
                found = new SantanderBankReport();
                DateTime? detected = null;
                foreach (XElement row in lines.Where(r => GetRowNumber(r) >= 4))
                {
                    int rowNum = GetRowNumber(row);
                    string dateRaw = GetCellText(FindCell(row, 1), strings).Trim();
                    string history = GetCellText(FindCell(row, 2), strings).Trim();
                    string document = GetCellText(FindCell(row, 3), strings).Trim();
                    string amountRaw = GetCellText(FindCell(row, 4), strings).Trim();
                    string balanceRaw = GetCellText(FindCell(row, 5), strings).Trim();
                    if (dateRaw.Length == 0 && history.Length == 0 && amountRaw.Length == 0) continue;
                    if (dateRaw.Length == 0 || history.Length == 0 || amountRaw.Length == 0)
                        throw new InvalidDataException("Linha " + rowNum + ": data, histórico ou valor ausente.");
                    DateTime date;
                    if (!ParseBankStatementDate(dateRaw, out date))
                        throw new InvalidDataException("Linha " + rowNum + ": data não reconhecida: " + dateRaw);
                    if (detected.HasValue && detected.Value.Date != date.Date)
                        throw new InvalidDataException("Extrato com datas diferentes: " + detected.Value.ToString("dd/MM/yyyy") + " e " + date.ToString("dd/MM/yyyy"));
                    detected = date.Date;
                    long cents = ParseMoneyCents(amountRaw);
                    if (cents == 0) throw new InvalidDataException("Linha " + rowNum + ": valor zerado.");
                    if (cents > 0) checked { found.CreditCents += cents; }
                    else checked { found.DebitCents += Math.Abs(cents); }
                    found.Rows.Add(new Dictionary<string, object> {
                        { "rowNumber", rowNum }, { "date", date.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) },
                        { "history", history }, { "document", document }, { "valueCents", cents },
                        { "balance", balanceRaw }
                    });
                }
                if (!detected.HasValue || found.Rows.Count == 0)
                    throw new InvalidDataException("Extrato sem lançamentos nas colunas A:E.");
                found.Date = detected.Value;
            }
            if (found == null)
                throw new InvalidDataException("Layout do extrato COR não encontrado: cabeçalhos Data/Histórico/Documento/Valor/Saldo na linha 3.");
            return found;
        }
    }

    private static bool ParseBankStatementDate(string raw, out DateTime date)
    {
        string text = (raw ?? "").Trim();
        if (DateTime.TryParseExact(text, new[] { "dd/MM/yyyy", "d/M/yyyy", "dd-MM-yyyy", "yyyy-MM-dd", "yyyy-MM-ddTHH:mm:ss" },
            CultureInfo.GetCultureInfo("pt-BR"), DateTimeStyles.None, out date)) return true;
        double serial;
        if (double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out serial) && serial > 1 && serial < 2958465)
        {
            try { date = DateTime.FromOADate(serial); return true; } catch (ArgumentException) { }
        }
        date = DateTime.MinValue; return false;
    }

    private static Dictionary<string, object> ReadSoomarExpenses(Dictionary<string, object> request)
    {
        string period = GetString(request, "period").Trim();
        if (period.Length == 0) period = DateTime.Now.ToString("yyyyMM", CultureInfo.InvariantCulture);
        if (!Regex.IsMatch(period, @"^\d{6}$"))
            throw new InvalidOperationException("Período Soomar inválido. Esperado AAAAMM: " + period);

        string directory = GetString(request, "directory").Trim();
        if (directory.Length == 0) directory = DefaultSoomarDirectory;
        string fileName = "PNB_Despesas_Soomar_" + period + ".xlsx";
        string workbookPath = Path.Combine(directory, fileName);
        if (!File.Exists(workbookPath))
            throw new FileNotFoundException("Arquivo Soomar do mês não encontrado: " + workbookPath, workbookPath);

        List<Dictionary<string, object>> rows = ReadSoomarExpensesOpenXml(workbookPath);
        return new Dictionary<string, object>
        {
            { "ok", true },
            { "period", period },
            { "workbookPath", workbookPath },
            { "workbookName", fileName },
            { "rows", rows.ToArray() },
            { "reader", "openxml-direct" }
        };
    }

    private static List<Dictionary<string, object>> ReadSoomarExpensesOpenXml(string workbookPath)
    {
        using (FileStream stream = new FileStream(workbookPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Read, false))
        {
            List<string> sharedStrings = ReadSharedStrings(archive);
            foreach (ZipArchiveEntry entry in archive.Entries.Where(e => e.FullName.StartsWith("xl/worksheets/", StringComparison.OrdinalIgnoreCase) && e.FullName.EndsWith(".xml", StringComparison.OrdinalIgnoreCase)))
            {
                XDocument document = LoadXmlEntry(entry);
                XElement sheetData = document.Root.Element(SpreadsheetNs + "sheetData");
                if (sheetData == null) continue;
                List<XElement> sheetRows = sheetData.Elements(SpreadsheetNs + "row").ToList();
                int headerRowNumber = 0;
                int valueColumn = 0;
                int historyColumn = 0;

                foreach (XElement row in sheetRows.Take(20))
                {
                    int currentValueColumn = 0;
                    int currentHistoryColumn = 0;
                    foreach (XElement cell in row.Elements(SpreadsheetNs + "c"))
                    {
                        string header = NormalizeHeader(GetCellText(cell, sharedStrings));
                        int col = GetColumnNumber(GetCellReference(cell));
                        if (header == "pnb_valor") currentValueColumn = col;
                        if (header == "pnb_hist") currentHistoryColumn = col;
                    }
                    if (currentValueColumn > 0 && currentHistoryColumn > 0)
                    {
                        headerRowNumber = GetRowNumber(row);
                        valueColumn = currentValueColumn;
                        historyColumn = currentHistoryColumn;
                        break;
                    }
                }

                if (headerRowNumber == 0) continue;
                var result = new List<Dictionary<string, object>>();
                foreach (XElement row in sheetRows.Where(r => GetRowNumber(r) > headerRowNumber).OrderBy(GetRowNumber))
                {
                    XElement valueCell = FindCell(row, valueColumn);
                    XElement historyCell = FindCell(row, historyColumn);
                    string history = GetCellText(historyCell, sharedStrings).Trim();
                    long valueCents = ParseMoneyCents(GetCellText(valueCell, sharedStrings));
                    if (valueCents == 0 || history.Length == 0) continue;
                    result.Add(new Dictionary<string, object>
                    {
                        { "rowNumber", GetRowNumber(row) },
                        { "history", history },
                        { "valueCents", valueCents }
                    });
                }
                return result;
            }
        }
        throw new InvalidDataException("Não foi possível localizar as colunas PNB_VALOR e PNB_HIST no arquivo Soomar.");
    }

    private static long ParseMoneyCents(string rawValue)
    {
        string raw = (rawValue ?? "").Replace("R$", "").Replace("\u00A0", " ").Trim();
        if (raw.Length == 0 || raw == "-") return 0;
        decimal value;
        if (raw.IndexOf(',') >= 0)
        {
            if (decimal.TryParse(raw, NumberStyles.Any, CultureInfo.GetCultureInfo("pt-BR"), out value))
                return Convert.ToInt64(Math.Round(value * 100m, MidpointRounding.AwayFromZero));
        }
        if (decimal.TryParse(raw, NumberStyles.Any, CultureInfo.InvariantCulture, out value))
            return Convert.ToInt64(Math.Round(value * 100m, MidpointRounding.AwayFromZero));
        if (decimal.TryParse(raw, NumberStyles.Any, CultureInfo.GetCultureInfo("pt-BR"), out value))
            return Convert.ToInt64(Math.Round(value * 100m, MidpointRounding.AwayFromZero));
        throw new InvalidDataException("Valor inválido encontrado em PNB_VALOR: " + rawValue);
    }

    private static Dictionary<string, object> SyncInternalCommissionsOpenXml(string workbookPath, DateTime paymentDate, List<ExportRow> rows)
    {
        string directory = Path.GetDirectoryName(workbookPath);
        string tempPath = Path.Combine(directory, ".positiva_sync_" + Guid.NewGuid().ToString("N") + ".xlsx");
        var missing = new List<string>();
        var ambiguous = new List<string>();
        int updated = 0;
        int insertedRows = 0;

        try
        {
            File.Copy(workbookPath, tempPath, true);

            using (FileStream stream = new FileStream(tempPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
            using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Update, false))
            {
                List<string> sharedStrings = ReadSharedStrings(archive);
                Layout layout = FindLayout(archive, sharedStrings);
                if (layout == null)
                    throw new InvalidOperationException("Não foi possível identificar com segurança Nome, Data, Valor, Adicional e Adicional 2 na planilha principal.");

                List<FormulaSnapshot> formulasBefore = CaptureFormulas(layout.Document);
                insertedRows = EnsureDataRowCapacity(layout, rows.Count);
                int capacity = layout.DataEndRow - layout.DataStartRow + 1;

                for (int i = 0; i < capacity; i++)
                {
                    int targetRow = layout.DataStartRow + i;
                    XElement nameCell = GetOrCreateCell(layout.Document, targetRow, layout.NameCol);
                    XElement dateCell = GetOrCreateCell(layout.Document, targetRow, layout.DateCol);
                    XElement primaryCell = GetOrCreateCell(layout.Document, targetRow, layout.PrimaryCol);
                    XElement additionalCell = GetOrCreateCell(layout.Document, targetRow, layout.AdditionalCol);
                    XElement additional2Cell = GetOrCreateCell(layout.Document, targetRow, layout.Additional2Col);

                    EnsureWritableInputCell(nameCell, "Nome", i < rows.Count ? rows[i].Name : "linha vazia");
                    EnsureWritableInputCell(dateCell, "Data", i < rows.Count ? rows[i].Name : "linha vazia");
                    EnsureWritableInputCell(primaryCell, "Valor", i < rows.Count ? rows[i].Name : "linha vazia");
                    EnsureWritableInputCell(additionalCell, "Adicional", i < rows.Count ? rows[i].Name : "linha vazia");
                    EnsureWritableInputCell(additional2Cell, "Adicional 2", i < rows.Count ? rows[i].Name : "linha vazia");

                    if (i < rows.Count)
                    {
                        ExportRow row = rows[i];
                        SetInlineTextValue(nameCell, row.Name);
                        SetNumericValue(dateCell, paymentDate.ToOADate().ToString("0.###############", CultureInfo.InvariantCulture), false);
                        SetMoneyValue(primaryCell, row.PrimaryCents);
                        SetMoneyValue(additionalCell, row.AdditionalCents);
                        SetMoneyValue(additional2Cell, row.Additional2Cents);
                        row.Status = "Atualizado";
                        updated++;
                    }
                    else
                    {
                        ClearDataInputCells(nameCell, dateCell, primaryCell, additionalCell, additional2Cell);
                    }
                }

                ValidateOriginalFormulasPreserved(formulasBefore, CaptureFormulas(layout.Document));
                ValidateDataFormulaCoverage(layout);
                ReplaceXmlEntry(archive, layout.EntryName, layout.Document);
                RemoveCalculationChain(archive);
                ForceWorkbookRecalculation(archive);

                missing.Clear();
                ambiguous.Clear();
            }

            ValidateWorkbookPackage(tempPath);
            ReplaceFileAtomically(tempPath, workbookPath);
            tempPath = null;

            return new Dictionary<string, object>
            {
                { "ok", true },
                { "updated", updated },
                { "missing", missing.ToArray() },
                { "ambiguous", ambiguous.ToArray() },
                { "workbookPath", workbookPath },
                { "writer", "openxml-direct" },
                { "insertedRows", insertedRows },
                { "sourceOfNames", "protheus" }
            };
        }
        catch (UnauthorizedAccessException ex)
        {
            throw new IOException("Não foi possível gravar o arquivo de comissões. Verifique se a planilha está aberta no Excel ou bloqueada pelo OneDrive.", ex);
        }
        catch (IOException ex)
        {
            string message = ex.Message ?? "";
            if (message.IndexOf("being used", StringComparison.OrdinalIgnoreCase) >= 0 ||
                message.IndexOf("utilizado por outro processo", StringComparison.OrdinalIgnoreCase) >= 0 ||
                message.IndexOf("acesso", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                throw new IOException("A planilha de comissões está bloqueada por outro processo. Feche o arquivo no Excel e execute novamente.", ex);
            }
            throw;
        }
        finally
        {
            if (!string.IsNullOrEmpty(tempPath))
            {
                try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { }
            }
        }
    }

    private static List<string> ReadSharedStrings(ZipArchive archive)
    {
        var values = new List<string>();
        ZipArchiveEntry entry = archive.GetEntry("xl/sharedStrings.xml");
        if (entry == null) return values;

        XDocument document = LoadXmlEntry(entry);
        foreach (XElement item in document.Root.Elements(SpreadsheetNs + "si"))
        {
            string text = string.Concat(item.Descendants(SpreadsheetNs + "t").Select(t => t.Value));
            values.Add(text ?? "");
        }
        return values;
    }

    private static Layout FindLayout(ZipArchive archive, List<string> sharedStrings)
    {
        List<string> worksheetNames = archive.Entries
            .Where(e => e.FullName.StartsWith("xl/worksheets/", StringComparison.OrdinalIgnoreCase) && e.FullName.EndsWith(".xml", StringComparison.OrdinalIgnoreCase))
            .Select(e => e.FullName)
            .ToList();

        foreach (string entryName in worksheetNames)
        {
            ZipArchiveEntry entry = archive.GetEntry(entryName);
            if (entry == null) continue;
            XDocument document = LoadXmlEntry(entry);
            XElement sheetData = document.Root.Element(SpreadsheetNs + "sheetData");
            if (sheetData == null) continue;

            List<XElement> rows = sheetData.Elements(SpreadsheetNs + "row").ToList();
            int lastRow = rows.Select(GetRowNumber).DefaultIfEmpty(0).Max();

            foreach (XElement row in rows.Take(20))
            {
                int headerRow = GetRowNumber(row);
                int nameCol = 0, dateCol = 0, primaryCol = 0, additionalCol = 0, additional2Col = 0;

                foreach (XElement cell in row.Elements(SpreadsheetNs + "c"))
                {
                    int col = GetColumnNumber(GetCellReference(cell));
                    if (col <= 0 || col > 40) continue;
                    string text = NormalizeHeader(GetCellText(cell, sharedStrings));
                    if (text == "nome") nameCol = col;
                    else if (text == "data") dateCol = col;
                    else if (text == "valor") primaryCol = col;
                    else if (text.Contains("adicional 2")) additional2Col = col;
                    else if (text.Contains("adicional")) additionalCol = col;
                }

                if (nameCol > 0 && dateCol > 0 && primaryCol > 0 && additionalCol > 0 && additional2Col > 0 &&
                    nameCol < dateCol && dateCol < primaryCol && primaryCol < additionalCol && additionalCol < additional2Col)
                {
                    int totalCol, dataStartRow, dataEndRow;
                    if (!TryFindDataRegion(document, headerRow, dateCol, primaryCol, out totalCol, out dataStartRow, out dataEndRow))
                        continue;

                    return new Layout
                    {
                        EntryName = entryName,
                        Document = document,
                        HeaderRow = headerRow,
                        NameCol = nameCol,
                        DateCol = dateCol,
                        TotalCol = totalCol,
                        PrimaryCol = primaryCol,
                        AdditionalCol = additionalCol,
                        Additional2Col = additional2Col,
                        DataStartRow = dataStartRow,
                        DataEndRow = dataEndRow,
                        LastRow = lastRow
                    };
                }
            }
        }
        return null;
    }

    private static bool TryFindDataRegion(XDocument document, int headerRow, int dateCol, int primaryCol, out int totalCol, out int dataStartRow, out int dataEndRow)
    {
        totalCol = 0;
        dataStartRow = 0;
        dataEndRow = 0;
        XElement sheetData = document.Root.Element(SpreadsheetNs + "sheetData");
        if (sheetData == null) return false;

        List<XElement> rows = sheetData.Elements(SpreadsheetNs + "row")
            .Where(r => GetRowNumber(r) > headerRow)
            .OrderBy(GetRowNumber)
            .ToList();

        foreach (XElement row in rows)
        {
            int rowNumber = GetRowNumber(row);
            XElement formulaCell = row.Elements(SpreadsheetNs + "c")
                .FirstOrDefault(c =>
                {
                    int col = GetColumnNumber(GetCellReference(c));
                    return col > dateCol && col < primaryCol && c.Element(SpreadsheetNs + "f") != null;
                });
            if (formulaCell == null) continue;

            totalCol = GetColumnNumber(GetCellReference(formulaCell));
            dataStartRow = rowNumber;
            dataEndRow = rowNumber;
            int expected = rowNumber + 1;
            foreach (XElement nextRow in rows.Where(r => GetRowNumber(r) > rowNumber))
            {
                int nextNumber = GetRowNumber(nextRow);
                if (nextNumber != expected) break;
                XElement nextFormula = FindCell(nextRow, totalCol);
                if (nextFormula == null || nextFormula.Element(SpreadsheetNs + "f") == null) break;
                dataEndRow = nextNumber;
                expected++;
            }
            return true;
        }
        return false;
    }

    private static int EnsureDataRowCapacity(Layout layout, int requiredRows)
    {
        int currentCapacity = layout.DataEndRow - layout.DataStartRow + 1;
        if (requiredRows <= currentCapacity) return 0;

        int addCount = requiredRows - currentCapacity;
        EnsureExpandableTailIsSafe(layout.Document, layout.DataEndRow);
        XElement templateRow = FindRow(layout.Document, layout.DataEndRow);
        if (templateRow == null) throw new InvalidDataException("Não foi possível localizar a última linha-modelo da tabela de comissões.");

        ShiftRowsDown(layout.Document, layout.DataEndRow, addCount);

        XElement sheetData = layout.Document.Root.Element(SpreadsheetNs + "sheetData");
        XElement insertAfter = FindRow(layout.Document, layout.DataEndRow);
        for (int i = 1; i <= addCount; i++)
        {
            int newRowNumber = layout.DataEndRow + i;
            XElement newRow = new XElement(templateRow);
            RebaseClonedRow(newRow, newRowNumber, layout);
            insertAfter.AddAfterSelf(newRow);
            insertAfter = newRow;
        }

        layout.DataEndRow += addCount;
        layout.LastRow += addCount;
        UpdateDimensionForInsertedRows(layout.Document, addCount);
        return addCount;
    }

    private static XElement FindRow(XDocument document, int rowNumber)
    {
        XElement sheetData = document.Root.Element(SpreadsheetNs + "sheetData");
        if (sheetData == null) return null;
        return sheetData.Elements(SpreadsheetNs + "row").FirstOrDefault(r => GetRowNumber(r) == rowNumber);
    }

    private static void EnsureExpandableTailIsSafe(XDocument document, int afterRow)
    {
        XElement sheetData = document.Root.Element(SpreadsheetNs + "sheetData");
        if (sheetData == null) throw new InvalidDataException("A planilha não possui sheetData.");
        bool hasFormulaBelow = sheetData.Elements(SpreadsheetNs + "row")
            .Where(r => GetRowNumber(r) > afterRow)
            .SelectMany(r => r.Elements(SpreadsheetNs + "c"))
            .Any(c => c.Element(SpreadsheetNs + "f") != null);
        if (hasFormulaBelow)
            throw new InvalidDataException("A tabela precisa crescer, mas existem fórmulas abaixo dela. A expansão foi bloqueada para não alterar cálculos externos.");
    }

    private static void ShiftRowsDown(XDocument document, int afterRow, int count)
    {
        XElement sheetData = document.Root.Element(SpreadsheetNs + "sheetData");
        if (sheetData == null) throw new InvalidDataException("A planilha não possui sheetData.");

        List<XElement> rows = sheetData.Elements(SpreadsheetNs + "row")
            .Where(r => GetRowNumber(r) > afterRow)
            .OrderByDescending(GetRowNumber)
            .ToList();

        foreach (XElement row in rows)
        {
            int newRowNumber = GetRowNumber(row) + count;
            row.SetAttributeValue("r", newRowNumber.ToString(CultureInfo.InvariantCulture));
            foreach (XElement cell in row.Elements(SpreadsheetNs + "c"))
            {
                int col = GetColumnNumber(GetCellReference(cell));
                cell.SetAttributeValue("r", ColumnName(col) + newRowNumber.ToString(CultureInfo.InvariantCulture));
            }
        }
    }

    private static void RebaseClonedRow(XElement row, int newRowNumber, Layout layout)
    {
        row.SetAttributeValue("r", newRowNumber.ToString(CultureInfo.InvariantCulture));
        foreach (XElement cell in row.Elements(SpreadsheetNs + "c"))
        {
            int col = GetColumnNumber(GetCellReference(cell));
            cell.SetAttributeValue("r", ColumnName(col) + newRowNumber.ToString(CultureInfo.InvariantCulture));

            if (col == layout.TotalCol)
            {
                CreateExplicitTotalFormula(cell, newRowNumber, layout);
            }
            else if (col == layout.NameCol || col == layout.DateCol || col == layout.PrimaryCol ||
                     col == layout.AdditionalCol || col == layout.Additional2Col)
            {
                ClearCellContent(cell);
            }
            else
            {
                XElement formula = cell.Element(SpreadsheetNs + "f");
                if (formula != null) formula.Remove();
                XElement value = cell.Element(SpreadsheetNs + "v");
                if (value != null) value.Remove();
                XElement inlineString = cell.Element(SpreadsheetNs + "is");
                if (inlineString != null) inlineString.Remove();
                XAttribute type = cell.Attribute("t");
                if (type != null) type.Remove();
            }
        }
    }

    private static void CreateExplicitTotalFormula(XElement cell, int rowNumber, Layout layout)
    {
        ClearCellContent(cell);
        string formulaText = ColumnName(layout.PrimaryCol) + rowNumber.ToString(CultureInfo.InvariantCulture) + "+" +
                             ColumnName(layout.AdditionalCol) + rowNumber.ToString(CultureInfo.InvariantCulture) + "+" +
                             ColumnName(layout.Additional2Col) + rowNumber.ToString(CultureInfo.InvariantCulture);
        cell.Add(new XElement(SpreadsheetNs + "f", formulaText));
        cell.Add(new XElement(SpreadsheetNs + "v", "0"));
    }

    private static void ClearCellContent(XElement cell)
    {
        XAttribute type = cell.Attribute("t");
        if (type != null) type.Remove();
        XElement formula = cell.Element(SpreadsheetNs + "f");
        if (formula != null) formula.Remove();
        XElement value = cell.Element(SpreadsheetNs + "v");
        if (value != null) value.Remove();
        XElement inlineString = cell.Element(SpreadsheetNs + "is");
        if (inlineString != null) inlineString.Remove();
    }

    private static void SetInlineTextValue(XElement cell, string value)
    {
        if (cell.Element(SpreadsheetNs + "f") != null)
            throw new InvalidOperationException("Tentativa de alterar uma célula de fórmula foi bloqueada.");
        ClearCellContent(cell);
        if (string.IsNullOrEmpty(value)) return;
        cell.SetAttributeValue("t", "inlineStr");
        cell.Add(new XElement(SpreadsheetNs + "is", new XElement(SpreadsheetNs + "t", value)));
    }

    private static void ClearDataInputCells(XElement nameCell, XElement dateCell, XElement primaryCell, XElement additionalCell, XElement additional2Cell)
    {
        SetInlineTextValue(nameCell, null);
        SetNumericValue(dateCell, null, true);
        SetNumericValue(primaryCell, null, true);
        SetNumericValue(additionalCell, null, true);
        SetNumericValue(additional2Cell, null, true);
    }

    private static void ValidateDataFormulaCoverage(Layout layout)
    {
        for (int rowNumber = layout.DataStartRow; rowNumber <= layout.DataEndRow; rowNumber++)
        {
            XElement row = FindRow(layout.Document, rowNumber);
            XElement totalCell = row == null ? null : FindCell(row, layout.TotalCol);
            if (totalCell == null || totalCell.Element(SpreadsheetNs + "f") == null)
                throw new InvalidDataException("A fórmula de total não foi encontrada na linha " + rowNumber.ToString(CultureInfo.InvariantCulture) + ". O arquivo não será salvo.");
        }
    }

    private static void UpdateDimensionForInsertedRows(XDocument document, int insertedRows)
    {
        XElement dimension = document.Root.Element(SpreadsheetNs + "dimension");
        if (dimension == null || insertedRows <= 0) return;
        string reference = (string)dimension.Attribute("ref") ?? "";
        Match match = Regex.Match(reference, @"^([A-Z]+)(\d+):([A-Z]+)(\d+)$", RegexOptions.IgnoreCase);
        if (!match.Success) return;
        int lastRow;
        if (!int.TryParse(match.Groups[4].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out lastRow)) return;
        dimension.SetAttributeValue("ref", match.Groups[1].Value + match.Groups[2].Value + ":" + match.Groups[3].Value + (lastRow + insertedRows).ToString(CultureInfo.InvariantCulture));
    }

    private static Dictionary<string, List<int>> BuildNameIndex(Layout layout, List<string> sharedStrings)
    {
        var index = new Dictionary<string, List<int>>(StringComparer.OrdinalIgnoreCase);
        XElement sheetData = layout.Document.Root.Element(SpreadsheetNs + "sheetData");
        if (sheetData == null) return index;

        foreach (XElement row in sheetData.Elements(SpreadsheetNs + "row"))
        {
            int rowNumber = GetRowNumber(row);
            if (rowNumber <= layout.HeaderRow || rowNumber > layout.LastRow) continue;
            XElement cell = FindCell(row, layout.NameCol);
            if (cell == null) continue;
            string name = GetCellText(cell, sharedStrings).Trim();
            if (name.Length == 0) continue;
            string key = NormalizeName(name);
            List<int> list;
            if (!index.TryGetValue(key, out list))
            {
                list = new List<int>();
                index[key] = list;
            }
            list.Add(rowNumber);
        }
        return index;
    }

    private static XElement GetOrCreateCell(XDocument document, int rowNumber, int columnNumber)
    {
        XElement sheetData = document.Root.Element(SpreadsheetNs + "sheetData");
        if (sheetData == null) throw new InvalidDataException("A planilha não possui sheetData.");

        XElement row = sheetData.Elements(SpreadsheetNs + "row").FirstOrDefault(r => GetRowNumber(r) == rowNumber);
        if (row == null)
        {
            row = new XElement(SpreadsheetNs + "row", new XAttribute("r", rowNumber));
            XElement nextRow = sheetData.Elements(SpreadsheetNs + "row").FirstOrDefault(r => GetRowNumber(r) > rowNumber);
            if (nextRow != null) nextRow.AddBeforeSelf(row); else sheetData.Add(row);
        }

        XElement existing = FindCell(row, columnNumber);
        if (existing != null) return existing;

        string cellRef = ColumnName(columnNumber) + rowNumber.ToString(CultureInfo.InvariantCulture);
        XElement cell = new XElement(SpreadsheetNs + "c", new XAttribute("r", cellRef));
        XElement next = row.Elements(SpreadsheetNs + "c").FirstOrDefault(c => GetColumnNumber(GetCellReference(c)) > columnNumber);
        if (next != null) next.AddBeforeSelf(cell); else row.Add(cell);
        return cell;
    }

    private static XElement FindCell(XElement row, int columnNumber)
    {
        return row.Elements(SpreadsheetNs + "c").FirstOrDefault(c => GetColumnNumber(GetCellReference(c)) == columnNumber);
    }

    private static void EnsureWritableInputCell(XElement cell, string field, string name)
    {
        if (cell.Element(SpreadsheetNs + "f") != null)
            throw new InvalidOperationException("Segurança: a célula de " + field + " de " + name + " contém fórmula e não será sobrescrita.");
    }

    private static void SetMoneyValue(XElement cell, long cents)
    {
        if (cents == 0)
        {
            SetNumericValue(cell, null, true);
            return;
        }
        decimal value = ((decimal)cents) / 100m;
        SetNumericValue(cell, value.ToString("0.00", CultureInfo.InvariantCulture), false);
    }

    private static void SetNumericValue(XElement cell, string value, bool blank)
    {
        XAttribute type = cell.Attribute("t");
        if (type != null) type.Remove();
        XElement inlineString = cell.Element(SpreadsheetNs + "is");
        if (inlineString != null) inlineString.Remove();

        XElement formula = cell.Element(SpreadsheetNs + "f");
        if (formula != null) throw new InvalidOperationException("Tentativa de alterar uma célula de fórmula foi bloqueada.");

        XElement current = cell.Element(SpreadsheetNs + "v");
        if (blank)
        {
            if (current != null) current.Remove();
            return;
        }

        if (current == null)
        {
            current = new XElement(SpreadsheetNs + "v");
            cell.Add(current);
        }
        current.Value = value ?? "";
    }

    private static List<FormulaSnapshot> CaptureFormulas(XDocument document)
    {
        return document.Descendants(SpreadsheetNs + "c")
            .Where(c => c.Element(SpreadsheetNs + "f") != null)
            .Select(c => new FormulaSnapshot
            {
                CellRef = GetCellReference(c),
                FormulaXml = c.Element(SpreadsheetNs + "f").ToString(SaveOptions.DisableFormatting)
            })
            .OrderBy(f => f.CellRef, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static void ValidateOriginalFormulasPreserved(List<FormulaSnapshot> before, List<FormulaSnapshot> after)
    {
        var afterByCell = after.ToDictionary(f => f.CellRef, StringComparer.OrdinalIgnoreCase);
        foreach (FormulaSnapshot original in before)
        {
            FormulaSnapshot current;
            if (!afterByCell.TryGetValue(original.CellRef, out current) ||
                !string.Equals(original.FormulaXml, current.FormulaXml, StringComparison.Ordinal))
            {
                throw new InvalidDataException("A validação de segurança detectou alteração em fórmula original da célula " + original.CellRef + ". O arquivo não será salvo.");
            }
        }
    }

    private static void RemoveCalculationChain(ZipArchive archive)
    {
        ZipArchiveEntry calcChain = archive.GetEntry("xl/calcChain.xml");
        if (calcChain != null) calcChain.Delete();

        ZipArchiveEntry relsEntry = archive.GetEntry("xl/_rels/workbook.xml.rels");
        if (relsEntry != null)
        {
            XDocument rels = LoadXmlEntry(relsEntry);
            List<XElement> calcRelationships = rels.Root.Elements()
                .Where(e => (((string)e.Attribute("Type")) ?? "").EndsWith("/calcChain", StringComparison.OrdinalIgnoreCase))
                .ToList();
            foreach (XElement relationship in calcRelationships) relationship.Remove();
            ReplaceXmlEntry(archive, "xl/_rels/workbook.xml.rels", rels);
        }

        ZipArchiveEntry contentTypesEntry = archive.GetEntry("[Content_Types].xml");
        if (contentTypesEntry != null)
        {
            XDocument contentTypes = LoadXmlEntry(contentTypesEntry);
            List<XElement> overrides = contentTypes.Root.Elements()
                .Where(e => string.Equals(((string)e.Attribute("PartName")) ?? "", "/xl/calcChain.xml", StringComparison.OrdinalIgnoreCase))
                .ToList();
            foreach (XElement item in overrides) item.Remove();
            ReplaceXmlEntry(archive, "[Content_Types].xml", contentTypes);
        }
    }

    private static void ForceWorkbookRecalculation(ZipArchive archive)
    {
        ZipArchiveEntry entry = archive.GetEntry("xl/workbook.xml");
        if (entry == null) return;
        XDocument document = LoadXmlEntry(entry);
        XElement calcPr = document.Root.Element(SpreadsheetNs + "calcPr");
        if (calcPr == null)
        {
            calcPr = new XElement(SpreadsheetNs + "calcPr");
            document.Root.Add(calcPr);
        }
        calcPr.SetAttributeValue("calcMode", "auto");
        calcPr.SetAttributeValue("fullCalcOnLoad", "1");
        calcPr.SetAttributeValue("forceFullCalc", "1");
        ReplaceXmlEntry(archive, "xl/workbook.xml", document);
    }

    private static void ReplaceXmlEntry(ZipArchive archive, string entryName, XDocument document)
    {
        ZipArchiveEntry oldEntry = archive.GetEntry(entryName);
        DateTimeOffset timestamp = oldEntry != null ? oldEntry.LastWriteTime : DateTimeOffset.Now;
        if (oldEntry != null) oldEntry.Delete();
        ZipArchiveEntry newEntry = archive.CreateEntry(entryName, CompressionLevel.Optimal);
        try { newEntry.LastWriteTime = timestamp; } catch { }
        using (Stream stream = newEntry.Open())
        {
            document.Save(stream, SaveOptions.DisableFormatting);
        }
    }

    private static XDocument LoadXmlEntry(ZipArchiveEntry entry)
    {
        using (Stream stream = entry.Open())
        {
            return XDocument.Load(stream, LoadOptions.PreserveWhitespace);
        }
    }

    private static void ValidateWorkbookPackage(string path)
    {
        using (FileStream stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
        using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Read, false))
        {
            if (archive.GetEntry("[Content_Types].xml") == null || archive.GetEntry("xl/workbook.xml") == null)
                throw new InvalidDataException("O arquivo XLSX resultante não possui uma estrutura Office válida.");

            foreach (ZipArchiveEntry entry in archive.Entries.Where(e => e.FullName.StartsWith("xl/worksheets/", StringComparison.OrdinalIgnoreCase) && e.FullName.EndsWith(".xml", StringComparison.OrdinalIgnoreCase)))
            {
                LoadXmlEntry(entry);
            }
        }
    }

    private static void ReplaceFileAtomically(string tempPath, string workbookPath)
    {
        try
        {
            File.Replace(tempPath, workbookPath, null);
        }
        catch (PlatformNotSupportedException)
        {
            File.Copy(tempPath, workbookPath, true);
            File.Delete(tempPath);
        }
    }

    private static string GetCellText(XElement cell, List<string> sharedStrings)
    {
        if (cell == null) return "";
        string type = (string)cell.Attribute("t") ?? "";
        if (type == "s")
        {
            int index;
            string raw = (string)cell.Element(SpreadsheetNs + "v") ?? "";
            if (int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out index) && index >= 0 && index < sharedStrings.Count)
                return sharedStrings[index] ?? "";
            return "";
        }
        if (type == "inlineStr")
            return string.Concat(cell.Descendants(SpreadsheetNs + "t").Select(t => t.Value));
        return (string)cell.Element(SpreadsheetNs + "v") ?? "";
    }

    private static int GetRowNumber(XElement row)
    {
        int value;
        return int.TryParse((string)row.Attribute("r"), NumberStyles.Integer, CultureInfo.InvariantCulture, out value) ? value : 0;
    }

    private static string GetCellReference(XElement cell)
    {
        return (string)cell.Attribute("r") ?? "";
    }

    private static int GetColumnNumber(string cellReference)
    {
        if (string.IsNullOrEmpty(cellReference)) return 0;
        int value = 0;
        foreach (char ch in cellReference)
        {
            if (!char.IsLetter(ch)) break;
            value = value * 26 + (char.ToUpperInvariant(ch) - 'A' + 1);
        }
        return value;
    }

    private static string ColumnName(int columnNumber)
    {
        var sb = new StringBuilder();
        int n = columnNumber;
        while (n > 0)
        {
            n--;
            sb.Insert(0, (char)('A' + (n % 26)));
            n /= 26;
        }
        return sb.ToString();
    }

    private static List<ExportRow> ParseRows(Dictionary<string, object> request)
    {
        var result = new List<ExportRow>();
        object raw;
        if (!request.TryGetValue("rows", out raw) || raw == null) return result;
        IEnumerable enumerable = raw as IEnumerable;
        if (enumerable == null) return result;

        foreach (object item in enumerable)
        {
            var dict = item as Dictionary<string, object>;
            if (dict == null)
            {
                var generic = item as IDictionary<string, object>;
                if (generic != null) dict = new Dictionary<string, object>(generic);
            }
            if (dict == null) continue;
            string name = GetString(dict, "name").Trim();
            if (name.Length == 0) continue;
            result.Add(new ExportRow
            {
                Name = name,
                PrimaryCents = GetLong(dict, "primaryCents"),
                AdditionalCents = GetLong(dict, "additionalCents"),
                Additional2Cents = GetLong(dict, "additional2Cents"),
                Status = "Pendente"
            });
        }
        return result.OrderBy(r => r.Name, StringComparer.CurrentCultureIgnoreCase).ToList();
    }

    private static string NormalizeHeader(string value)
    {
        string s = (value ?? "").Trim().ToLowerInvariant();
        return Regex.Replace(s, @"\s+", " ");
    }

    private static string NormalizeName(string value)
    {
        string formD = (value ?? "").Trim().Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder();
        foreach (char ch in formD)
        {
            UnicodeCategory category = CharUnicodeInfo.GetUnicodeCategory(ch);
            if (category != UnicodeCategory.NonSpacingMark) sb.Append(ch);
        }
        string normalized = sb.ToString().Normalize(NormalizationForm.FormC).ToUpperInvariant();
        return Regex.Replace(normalized, @"\s+", " ").Trim();
    }

    private static string GetString(IDictionary<string, object> dict, string key)
    {
        object value;
        return dict != null && dict.TryGetValue(key, out value) && value != null ? Convert.ToString(value, CultureInfo.InvariantCulture) ?? "" : "";
    }

    private static long GetLong(IDictionary<string, object> dict, string key)
    {
        object value;
        if (dict == null || !dict.TryGetValue(key, out value) || value == null) return 0;
        long result;
        if (long.TryParse(Convert.ToString(value, CultureInfo.InvariantCulture), NumberStyles.Any, CultureInfo.InvariantCulture, out result)) return result;
        double d;
        if (double.TryParse(Convert.ToString(value, CultureInfo.InvariantCulture), NumberStyles.Any, CultureInfo.InvariantCulture, out d)) return Convert.ToInt64(Math.Round(d));
        return 0;
    }

    private static Dictionary<string, object> ReadNativeMessage()
    {
        Stream input = Console.OpenStandardInput();
        byte[] lengthBytes = ReadExact(input, 4);
        if (lengthBytes == null) throw new EndOfStreamException("Mensagem nativa vazia.");
        int length = BitConverter.ToInt32(lengthBytes, 0);
        if (length <= 0 || length > 16 * 1024 * 1024) throw new InvalidDataException("Tamanho de mensagem nativa inválido.");
        byte[] data = ReadExact(input, length);
        if (data == null) throw new EndOfStreamException("Mensagem nativa incompleta.");
        string json = Encoding.UTF8.GetString(data);
        var serializer = new JavaScriptSerializer();
        serializer.MaxJsonLength = 16 * 1024 * 1024;
        return serializer.Deserialize<Dictionary<string, object>>(json);
    }

    private static void WriteNativeMessage(Dictionary<string, object> response)
    {
        var serializer = new JavaScriptSerializer();
        serializer.MaxJsonLength = 16 * 1024 * 1024;
        byte[] payload = Encoding.UTF8.GetBytes(serializer.Serialize(response));
        byte[] length = BitConverter.GetBytes(payload.Length);
        Stream output = Console.OpenStandardOutput();
        output.Write(length, 0, length.Length);
        output.Write(payload, 0, payload.Length);
        output.Flush();
    }

    private static byte[] ReadExact(Stream stream, int count)
    {
        byte[] buffer = new byte[count];
        int offset = 0;
        while (offset < count)
        {
            int read = stream.Read(buffer, offset, count - offset);
            if (read <= 0) return offset == 0 ? null : buffer.Take(offset).ToArray();
            offset += read;
        }
        return buffer;
    }
}
