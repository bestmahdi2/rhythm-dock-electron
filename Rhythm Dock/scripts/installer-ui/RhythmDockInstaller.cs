using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using Microsoft.Win32;

[assembly: AssemblyTitle("Rhythm Dock Setup")]
[assembly: AssemblyDescription("Modern installer for Rhythm Dock")]
[assembly: AssemblyProduct("Rhythm Dock")]
[assembly: AssemblyCompany("Masterous")]

namespace RhythmDockInstaller
{
    public static class BuildConfig
    {
        // Replaced at build time by scripts/build-custom-installer.js
        public const string Version = "__RHYTHM_VERSION__";
        public const string AppGuid = "__RHYTHM_APP_GUID__";
        public const string UninstallKey = "__RHYTHM_UNINSTALL_KEY__";
        public const string Arch = "__RHYTHM_ARCH__";
        public const string ProductName = "Rhythm Dock";
        public const string ExeName = "Rhythm Dock.exe";
        public const string Magic = "RHYTHM_DOCK_SFX1";
    }

    internal static class VersionHelper
    {
        public static int[] Parse(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            string clean = raw.Trim();
            if (clean.StartsWith("v", StringComparison.OrdinalIgnoreCase))
            {
                clean = clean.Substring(1);
            }
            int dash = clean.IndexOf('-');
            if (dash >= 0) clean = clean.Substring(0, dash);
            int plus = clean.IndexOf('+');
            if (plus >= 0) clean = clean.Substring(0, plus);

            string[] parts = clean.Split('.');
            if (parts.Length < 2) return null;
            int[] nums = new int[3];
            for (int i = 0; i < 3; i++)
            {
                int val = 0;
                if (i < parts.Length && !int.TryParse(parts[i], out val))
                {
                    return null;
                }
                nums[i] = val;
            }
            return nums;
        }

        // Returns 1 if a > b, -1 if a < b, 0 if equal.
        public static int Compare(string a, string b)
        {
            int[] va = Parse(a);
            int[] vb = Parse(b);
            if (va == null || vb == null) return 0;
            for (int i = 0; i < 3; i++)
            {
                if (va[i] != vb[i]) return va[i] > vb[i] ? 1 : -1;
            }
            return 0;
        }
    }

    internal class ExistingInstallInfo
    {
        public string Version;
        public string InstallLocation;
        public string UninstallerPath;
        public bool IsPerMachine;
        public RegistryView View;

        public bool CanUninstall
        {
            get
            {
                return !string.IsNullOrEmpty(InstallLocation) && !string.IsNullOrEmpty(UninstallerPath) &&
                    RegistryProbe.SamePath(UninstallerPath, Path.Combine(InstallLocation, "Uninstall " + BuildConfig.ExeName)) &&
                    File.Exists(UninstallerPath);
            }
        }
    }

    internal static class RegistryProbe
    {
        public static string NormalizePath(string path)
        {
            if (string.IsNullOrWhiteSpace(path)) return null;
            try
            {
                string expanded = Environment.ExpandEnvironmentVariables(path.Trim().Trim('"'));
                if (!Path.IsPathRooted(expanded)) return null;
                return Path.GetFullPath(expanded).TrimEnd('\\', '/');
            }
            catch { return null; }
        }

        public static bool SamePath(string first, string second)
        {
            string normalized = NormalizePath(first);
            return normalized != null && string.Equals(normalized, NormalizePath(second), StringComparison.OrdinalIgnoreCase);
        }

        private static string GetUninstallerPath(string command)
        {
            if (string.IsNullOrWhiteSpace(command)) return null;
            string value = command.Trim();
            bool quoted = value.StartsWith("\"");
            int end = quoted ? value.IndexOf('"', 1) : value.IndexOf(".exe", StringComparison.OrdinalIgnoreCase) + 4;
            if (end <= 3) return null;
            return NormalizePath(quoted ? value.Substring(1, end - 1) : value.Substring(0, end));
        }

        public static List<ExistingInstallInfo> DetectAll()
        {
            List<ExistingInstallInfo> installations = new List<ExistingInstallInfo>();
            RegistryView[] views = Environment.Is64BitOperatingSystem
                ? new RegistryView[] { RegistryView.Registry64, RegistryView.Registry32 }
                : new RegistryView[] { RegistryView.Default };
            foreach (RegistryHive hive in new RegistryHive[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
            {
                foreach (RegistryView view in views)
                {
                    ExistingInstallInfo info = TryRead(hive, view);
                    if (info == null) continue;
                    // Per-user registrations can be visible in both registry views.
                    int duplicate = installations.FindIndex(delegate(ExistingInstallInfo item)
                    {
                        return SamePath(item.InstallLocation, info.InstallLocation) && item.IsPerMachine == info.IsPerMachine;
                    });
                    if (duplicate < 0) installations.Add(info);
                    else if (!installations[duplicate].CanUninstall && info.CanUninstall) installations[duplicate] = info;
                }
            }
            return installations;
        }

        private static ExistingInstallInfo TryRead(RegistryHive hive, RegistryView view)
        {
            try
            {
                using (RegistryKey root = RegistryKey.OpenBaseKey(hive, view))
                using (RegistryKey uninstall = root.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + BuildConfig.UninstallKey))
                using (RegistryKey install = root.OpenSubKey(@"Software\" + BuildConfig.AppGuid))
                {
                    string version = uninstall == null ? null : uninstall.GetValue("DisplayVersion") as string;
                    string location = uninstall == null ? null : NormalizePath(uninstall.GetValue("InstallLocation") as string);
                    string uninstaller = uninstall == null ? null : GetUninstallerPath(uninstall.GetValue("UninstallString") as string);
                    string registeredLocation = install == null ? null : NormalizePath(install.GetValue("InstallLocation") as string);
                    if (registeredLocation != null) location = registeredLocation;
                    if (location == null && uninstaller != null)
                        location = NormalizePath(Path.GetDirectoryName(uninstaller));
                    if (location == null && version == null) return null;
                    if (string.IsNullOrWhiteSpace(version) && location != null)
                    {
                        string app = Path.Combine(location, BuildConfig.ExeName);
                        if (File.Exists(app)) version = FileVersionInfo.GetVersionInfo(app).ProductVersion;
                    }
                    return new ExistingInstallInfo { Version = version, InstallLocation = location, UninstallerPath = uninstaller,
                        IsPerMachine = hive == RegistryHive.LocalMachine, View = view };
                }
            }
            catch { return null; }
        }
    }

    internal static class PayloadExtractor
    {
        private const int TrailerSize = 32; // 16 bytes magic + 8 bytes offset + 8 bytes length

        public static bool HasEmbeddedPayload(string exePath, out long offset, out long length)
        {
            offset = 0;
            length = 0;
            try
            {
                using (FileStream fs = new FileStream(exePath, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    if (fs.Length < TrailerSize) return false;
                    fs.Seek(-TrailerSize, SeekOrigin.End);
                    byte[] trailer = new byte[TrailerSize];
                    int read = fs.Read(trailer, 0, TrailerSize);
                    if (read != TrailerSize) return false;

                    string magic = Encoding.ASCII.GetString(trailer, 0, 16);
                    if (magic != BuildConfig.Magic) return false;

                    offset = BitConverter.ToInt64(trailer, 16);
                    length = BitConverter.ToInt64(trailer, 24);
                    if (offset <= 0 || length <= 0 || offset + length > fs.Length - TrailerSize)
                    {
                        return false;
                    }
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        public static string ExtractToTemp(string exePath, Action<double> onProgress)
        {
            long offset;
            long length;
            if (!HasEmbeddedPayload(exePath, out offset, out length))
            {
                return null;
            }

            string tempDir = Path.Combine(Path.GetTempPath(), "RhythmDockSetup-" + Guid.NewGuid().ToString("N").Substring(0, 8));
            Directory.CreateDirectory(tempDir);
            string outPath = Path.Combine(tempDir, "RhythmDockPayload.exe");

            using (FileStream input = new FileStream(exePath, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (FileStream output = new FileStream(outPath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                input.Seek(offset, SeekOrigin.Begin);
                byte[] buffer = new byte[256 * 1024];
                long remaining = length;
                long copied = 0;
                while (remaining > 0)
                {
                    int toRead = (int)Math.Min(buffer.Length, remaining);
                    int n = input.Read(buffer, 0, toRead);
                    if (n <= 0) break;
                    output.Write(buffer, 0, n);
                    remaining -= n;
                    copied += n;
                    if (onProgress != null && length > 0)
                    {
                        onProgress((double)copied / (double)length);
                    }
                }
            }
            return outPath;
        }

        public static void CleanupTemp(string payloadPath)
        {
            if (string.IsNullOrEmpty(payloadPath)) return;
            try
            {
                string dir = Path.GetDirectoryName(payloadPath);
                if (File.Exists(payloadPath)) File.Delete(payloadPath);
                if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir)) Directory.Delete(dir, true);
            }
            catch
            {
                // Best-effort cleanup
            }
        }
    }

    // Modern Windows Vista/10/11 native folder picker via COM IFileOpenDialog.
    internal static class ModernFolderPicker
    {
        private const uint FOS_PICKFOLDERS = 0x00000020;
        private const uint FOS_FORCEFILESYSTEM = 0x00000040;
        private const uint FOS_PATHMUSTEXIST = 0x00000800;
        private const uint SIGDN_FILESYSPATH = 0x80058000;

        [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
        private class FileOpenDialogCom { }

        [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IFileOpenDialog
        {
            [PreserveSig] int Show(IntPtr parent);
            void SetFileTypes();
            void SetFileTypeIndex();
            void GetFileTypeIndex();
            void Advise();
            void Unadvise();
            void SetOptions(uint fos);
            void GetOptions(out uint pfos);
            void SetDefaultFolder(IShellItem psi);
            void SetFolder(IShellItem psi);
            void GetFolder(out IShellItem ppsi);
            void GetCurrentSelection(out IShellItem ppsi);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
            void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
            void GetResult(out IShellItem ppsi);
        }

        [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellItem
        {
            void BindToHandler();
            void GetParent();
            void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
            void GetAttributes();
            void Compare();
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        private static extern void SHCreateItemFromParsingName(
            [MarshalAs(UnmanagedType.LPWStr)] string pszPath,
            IntPtr pbc,
            ref Guid riid,
            [MarshalAs(UnmanagedType.Interface)] out IShellItem ppv);

        public static string PickFolder(IntPtr ownerHwnd, string initialPath)
        {
            IFileOpenDialog dialog = null;
            try
            {
                dialog = (IFileOpenDialog)new FileOpenDialogCom();
                uint options;
                dialog.GetOptions(out options);
                dialog.SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST);
                dialog.SetTitle("Choose Rhythm Dock installation folder");

                if (!string.IsNullOrWhiteSpace(initialPath) && Directory.Exists(initialPath))
                {
                    try
                    {
                        Guid iid = typeof(IShellItem).GUID;
                        IShellItem item;
                        SHCreateItemFromParsingName(initialPath, IntPtr.Zero, ref iid, out item);
                        dialog.SetFolder(item);
                    }
                    catch { }
                }

                int hr = dialog.Show(ownerHwnd);
                if (hr != 0) return null;

                IShellItem resultItem;
                dialog.GetResult(out resultItem);
                string selectedPath;
                resultItem.GetDisplayName(SIGDN_FILESYSPATH, out selectedPath);
                return selectedPath;
            }
            catch
            {
                return null;
            }
            finally
            {
                if (dialog != null) Marshal.ReleaseComObject(dialog);
            }
        }
    }

    public partial class Program
    {
        private static bool _previewMode = false;
        private static string _simulatedInstalledVersion = null;
        private static string _selfExePath;
        private static string _previewPage = "setup";
        private static string _uninstallLocation;
        private static bool _uninstallAllUsers;

        [STAThread]
        public static int Main(string[] args)
        {
            _selfExePath = Assembly.GetExecutingAssembly().Location;

            bool silent = false;
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i] ?? "";
                if (string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase))
                {
                    silent = true;
                }
                else if (string.Equals(a, "--preview", StringComparison.OrdinalIgnoreCase))
                {
                    _previewMode = true;
                }
                else if (a.StartsWith("--preview-page=", StringComparison.OrdinalIgnoreCase))
                {
                    _previewPage = a.Substring("--preview-page=".Length);
                }
                else if (a.StartsWith("--uninstall=", StringComparison.OrdinalIgnoreCase))
                {
                    _uninstallLocation = a.Substring("--uninstall=".Length);
                }
                else if (string.Equals(a, "--allusers", StringComparison.OrdinalIgnoreCase))
                {
                    _uninstallAllUsers = true;
                }
                else if (a.StartsWith("--simulate-installed=", StringComparison.OrdinalIgnoreCase))
                {
                    _simulatedInstalledVersion = a.Substring("--simulate-installed=".Length).Trim();
                }
            }

            if (silent)
            {
                return RunSilentPassthrough(args);
            }

            Application app = new Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            Window win = _uninstallLocation != null ? BuildUninstallWindow() : BuildWindow();
            app.MainWindow = win;
            win.Show();
            app.Run();
            return 0;
        }

        private static string QuoteArgIfNeeded(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\"\"";
            // electron-builder reads /D through StdUtils.GetParameter, which needs quoting for spaces.
            if (arg.IndexOf(' ') >= 0 || arg.IndexOf('\t') >= 0)
            {
                return "\"" + arg.Replace("\"", "\\\"") + "\"";
            }
            return arg;
        }

        private static int RunSilentPassthrough(string[] args)
        {
            string payloadPath = null;
            try
            {
                payloadPath = PayloadExtractor.ExtractToTemp(_selfExePath, null);
                if (string.IsNullOrEmpty(payloadPath))
                {
                    return 2;
                }

                StringBuilder argLine = new StringBuilder();
                for (int i = 0; i < args.Length; i++)
                {
                    if (i > 0) argLine.Append(' ');
                    if (args[i].StartsWith("/D=", StringComparison.OrdinalIgnoreCase))
                    {
                        // /D is the final NSIS argument. Recover paths passed without quotes, too.
                        argLine.Append(QuoteArgIfNeeded(string.Join(" ", args, i, args.Length - i)));
                        break;
                    }
                    argLine.Append(QuoteArgIfNeeded(args[i]));
                }

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = payloadPath;
                psi.Arguments = argLine.ToString();
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;

                using (Process proc = Process.Start(psi))
                {
                    if (proc == null) return 1;
                    proc.WaitForExit();
                    return proc.ExitCode;
                }
            }
            catch
            {
                return 1;
            }
            finally
            {
                PayloadExtractor.CleanupTemp(payloadPath);
            }
        }

        private static string DefaultInstallDir(bool allUsers)
        {
            if (allUsers)
            {
                string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
                if (Environment.Is64BitOperatingSystem)
                {
                    if (BuildConfig.Arch == "ia32")
                        pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
                    else
                        pf = Environment.GetEnvironmentVariable("ProgramW6432") ?? pf;
                }
                return Path.Combine(pf, BuildConfig.ProductName);
            }
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(local, "Programs", BuildConfig.ProductName);
        }

        private static string ValidateInstallFolder(string folder)
        {
            if (string.IsNullOrWhiteSpace(folder))
            {
                return "Please choose an installation folder.";
            }
            string clean = folder.Trim().TrimEnd('\\', '/');
            if (clean.Length < 3 || clean[1] != ':')
            {
                return "Enter a valid full folder path (for example C:\\Program Files\\Rhythm Dock).";
            }
            try
            {
                string full = Path.GetFullPath(clean);
                string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
                foreach (string name in new string[] { "RhythmDock", "Rhythm Dock", "rhythm-dock-electron" })
                {
                    string dataPath = Path.GetFullPath(Path.Combine(appData, name)).TrimEnd('\\') + "\\";
                    string installPath = full.TrimEnd('\\') + "\\";
                    if (installPath.StartsWith(dataPath, StringComparison.OrdinalIgnoreCase) ||
                        dataPath.StartsWith(installPath, StringComparison.OrdinalIgnoreCase))
                    {
                        return "This folder stores your Rhythm Dock library data. Choose a separate folder for program files.";
                    }
                }
                if (File.Exists(Path.Combine(full, "lyrics.db")) ||
                    File.Exists(Path.Combine(full, "data", "lyrics.db")) ||
                    Directory.Exists(Path.Combine(full, "RhythmDockData")))
                {
                    return "This folder contains Rhythm Dock user data (lyrics.db). Choose a separate folder to protect your library.";
                }
            }
            catch
            {
                return "The folder path contains invalid characters.";
            }
            return null;
        }

        private static bool ReplacedBySetup(ExistingInstallInfo installation, bool perMachine)
        {
            if (!installation.IsPerMachine) return true;
            if (!perMachine) return false;
            RegistryView view = Environment.Is64BitOperatingSystem && BuildConfig.Arch != "ia32"
                ? RegistryView.Registry64 : (Environment.Is64BitOperatingSystem ? RegistryView.Registry32 : RegistryView.Default);
            return installation.View == view;
        }

        private static void RemoveExistingInstall(ExistingInstallInfo installation)
        {
            string location = installation.InstallLocation;
            ExistingInstallInfo current = RegistryProbe.DetectAll().Find(delegate(ExistingInstallInfo item)
            {
                return item.IsPerMachine == installation.IsPerMachine && RegistryProbe.SamePath(item.InstallLocation, location);
            });
            if (current == null && !File.Exists(Path.Combine(location, BuildConfig.ExeName))) return;
            if (current == null || !current.CanUninstall ||
                !RegistryProbe.SamePath(current.UninstallerPath, installation.UninstallerPath) ||
                !string.Equals(current.Version, installation.Version, StringComparison.Ordinal))
                throw new InvalidOperationException("The installation at " + location + " has changed. Check its current entry before removing it.");
            string folderError = ValidateInstallFolder(location);
            if (folderError != null) throw new InvalidOperationException("Cannot safely uninstall " + location + ". " + folderError);

            // Like electron-builder, run a temporary copy with _?= to wait for the real uninstaller.
            string tempDir = Path.Combine(Path.GetTempPath(), "RhythmDockUninstall-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tempDir);
            string copy = Path.Combine(tempDir, "Uninstall Rhythm Dock.exe");
            try
            {
                File.Copy(current.UninstallerPath, copy);
                ProcessStartInfo psi = new ProcessStartInfo(copy);
                psi.Arguments = "/S /KEEP_APP_DATA --updated " + (current.IsPerMachine ? "/allusers" : "/currentuser") + " _?=" + location;
                psi.UseShellExecute = current.IsPerMachine;
                if (current.IsPerMachine) psi.Verb = "runas";
                else psi.CreateNoWindow = true;
                using (Process proc = Process.Start(psi))
                {
                    if (proc == null) throw new InvalidOperationException("Could not start the uninstaller at " + location + ".");
                    proc.WaitForExit();
                    bool stillRegistered = RegistryProbe.DetectAll().Exists(delegate(ExistingInstallInfo item)
                    {
                        return item.IsPerMachine == current.IsPerMachine && RegistryProbe.SamePath(item.InstallLocation, location);
                    });
                    if (proc.ExitCode != 0 || stillRegistered || File.Exists(Path.Combine(location, BuildConfig.ExeName)))
                        throw new InvalidOperationException("Could not remove Rhythm Dock from " + location + " (exit code " + proc.ExitCode + "). Close the application and try again.");
                }
            }
            finally { PayloadExtractor.CleanupTemp(copy); }
        }

        private static Window BuildWindow()
        {
            string xaml = GetWindowXaml();
            Window win = (Window)XamlReader.Parse(xaml);
            win.MaxHeight = SystemParameters.WorkArea.Height;
            win.MaxWidth = SystemParameters.WorkArea.Width;

            // Wire up controls
            Border dragHeader = (Border)win.FindName("DragHeader");
            Button minBtn = (Button)win.FindName("MinBtn");
            Button closeBtn = (Button)win.FindName("CloseBtn");
            TextBlock versionBadge = (TextBlock)win.FindName("VersionBadge");

            Border step1Pill = (Border)win.FindName("Step1Pill");
            Border step2Pill = (Border)win.FindName("Step2Pill");
            Border step3Pill = (Border)win.FindName("Step3Pill");
            TextBlock step1Text = (TextBlock)win.FindName("Step1Text");
            TextBlock step2Text = (TextBlock)win.FindName("Step2Text");
            TextBlock step3Text = (TextBlock)win.FindName("Step3Text");

            Grid pageSetup = (Grid)win.FindName("PageSetup");
            Grid pageInstalling = (Grid)win.FindName("PageInstalling");
            Grid pageDone = (Grid)win.FindName("PageDone");

            Border statusCard = (Border)win.FindName("StatusCard");
            TextBlock statusTitle = (TextBlock)win.FindName("StatusTitle");
            TextBlock statusBody = (TextBlock)win.FindName("StatusBody");
            CheckBox confirmOverrideCheck = (CheckBox)win.FindName("ConfirmOverrideCheck");

            Border existingInstallsCard = (Border)win.FindName("ExistingInstallsCard");
            StackPanel existingInstallsList = (StackPanel)win.FindName("ExistingInstallsList");
            CheckBox removeOtherInstallsCheck = (CheckBox)win.FindName("RemoveOtherInstallsCheck");
            TextBlock existingInstallsNote = (TextBlock)win.FindName("ExistingInstallsNote");

            Button scopeUserBtn = (Button)win.FindName("ScopeUserBtn");
            Button scopeAllBtn = (Button)win.FindName("ScopeAllBtn");
            TextBox pathBox = (TextBox)win.FindName("PathBox");
            Button browseBtn = (Button)win.FindName("BrowseBtn");
            TextBlock pathError = (TextBlock)win.FindName("PathError");
            Button cancelBtn = (Button)win.FindName("CancelBtn");
            Button installBtn = (Button)win.FindName("InstallBtn");

            TextBlock installHeadline = (TextBlock)win.FindName("InstallHeadline");
            TextBlock installSub = (TextBlock)win.FindName("InstallSub");
            TextBlock installPercent = (TextBlock)win.FindName("InstallPercent");
            ProgressBar installProgress = (ProgressBar)win.FindName("InstallProgress");

            TextBlock doneHeadline = (TextBlock)win.FindName("DoneHeadline");
            TextBlock doneLocation = (TextBlock)win.FindName("DoneLocation");
            CheckBox launchCheck = (CheckBox)win.FindName("LaunchCheck");
            Button finishBtn = (Button)win.FindName("FinishBtn");

            versionBadge.Text = "v" + BuildConfig.Version;
            doneHeadline.Text = "Rhythm Dock v" + BuildConfig.Version + " is ready";

            bool isInstalling = false;
            win.Closing += delegate(object sender, CancelEventArgs e) { if (isInstalling) e.Cancel = true; };
            bool installAllUsers = false;
            bool requiresOverrideConfirm = false;
            bool isUpgrade = false;

            // Detect existing installation
            List<ExistingInstallInfo> installations = new List<ExistingInstallInfo>();
            if (!string.IsNullOrWhiteSpace(_simulatedInstalledVersion))
            {
                ExistingInstallInfo simulated = new ExistingInstallInfo();
                simulated.Version = _simulatedInstalledVersion;
                simulated.InstallLocation = DefaultInstallDir(false);
                simulated.IsPerMachine = false;
                installations.Add(simulated);
            }
            else
            {
                installations = RegistryProbe.DetectAll();
            }
            ExistingInstallInfo existing = installations.Count > 0 ? installations[0] : null;

            if (existing != null)
            {
                installAllUsers = existing.IsPerMachine;
            }

            string initialPath = (existing != null && !string.IsNullOrWhiteSpace(existing.InstallLocation))
                ? existing.InstallLocation
                : DefaultInstallDir(installAllUsers);
            pathBox.Text = initialPath;

            // Configure Version Status Card (Ocean theme palette)
            Brush accentBrush = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#38BDF8"));
            Brush accentBg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#1838BDF8"));
            Brush accentBorder = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#4438BDF8"));

            Brush warnText = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#FBBF24"));
            Brush warnBg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#1AF59E0B"));
            Brush warnBorder = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#55F59E0B"));

            Brush dangerText = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#FB7185"));
            Brush dangerBg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#1AF43F5E"));
            Brush dangerBorder = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#55F43F5E"));

            foreach (ExistingInstallInfo item in installations)
            {
                if (VersionHelper.Parse(item.Version) != null && (VersionHelper.Parse(existing.Version) == null || VersionHelper.Compare(item.Version, existing.Version) > 0))
                    existing = item;
            }
            if (existing != null && !string.IsNullOrWhiteSpace(existing.Version))
            {
                int cmp = VersionHelper.Compare(BuildConfig.Version, existing.Version);
                if (cmp > 0)
                {
                    isUpgrade = true;
                    statusCard.Background = accentBg;
                    statusCard.BorderBrush = accentBorder;
                    statusTitle.Foreground = accentBrush;
                    statusTitle.Text = string.Format("Upgrading from v{0}  →  v{1}", existing.Version, BuildConfig.Version);
                    statusBody.Text = "Library data will be kept.";
                    installBtn.Content = "Upgrade Rhythm Dock";
                }
                else if (cmp == 0)
                {
                    requiresOverrideConfirm = true;
                    statusCard.Background = warnBg;
                    statusCard.BorderBrush = warnBorder;
                    statusTitle.Foreground = warnText;
                    statusTitle.Text = string.Format("Same version already installed (v{0})", existing.Version);
                    statusBody.Text = "Confirm to reinstall or repair this version.";
                    confirmOverrideCheck.Content = string.Format("Reinstall v{0} anyway", BuildConfig.Version);
                    confirmOverrideCheck.Visibility = Visibility.Visible;
                    installBtn.Content = "Reinstall Rhythm Dock";
                }
                else
                {
                    requiresOverrideConfirm = true;
                    statusCard.Background = dangerBg;
                    statusCard.BorderBrush = dangerBorder;
                    statusTitle.Foreground = dangerText;
                    statusTitle.Text = string.Format("Downgrade warning: v{0} is already installed", existing.Version);
                    statusBody.Text = string.Format("Installing older version v{0} is not recommended.", BuildConfig.Version);
                    confirmOverrideCheck.Content = string.Format("Downgrade to v{0} anyway", BuildConfig.Version);
                    confirmOverrideCheck.Visibility = Visibility.Visible;
                    installBtn.Content = "Downgrade Rhythm Dock";
                }
            }
            else
            {
                statusCard.Background = accentBg;
                statusCard.BorderBrush = accentBorder;
                statusTitle.Foreground = accentBrush;
                statusTitle.Text = "Ready to install Rhythm Dock v" + BuildConfig.Version;
                statusBody.Text = "Choose who can use Rhythm Dock.";
                installBtn.Content = "Install Rhythm Dock";
            }

            Action refreshExistingInstalls = delegate
            {
                existingInstallsCard.Visibility = installations.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
                existingInstallsList.Children.Clear();
                bool hasOther = false;
                bool hasRemovableOther = false;
                bool hasConflictingOther = false;
                foreach (ExistingInstallInfo installation in installations)
                {
                    bool sameFolder = RegistryProbe.SamePath(installation.InstallLocation, pathBox.Text);
                    bool removable = installation.CanUninstall && ValidateInstallFolder(installation.InstallLocation) == null;
                    if (!sameFolder) hasOther = true;
                    if (!sameFolder && removable) hasRemovableOther = true;
                    if (!sameFolder && ReplacedBySetup(installation, installAllUsers)) hasConflictingOther = true;
                    Grid row = new Grid { Margin = new Thickness(0, 0, 0, 4) };
                    row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(166) });
                    row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                    row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(94) });
                    string version = (string.IsNullOrWhiteSpace(installation.Version) ? "Unknown" : "v" + installation.Version) +
                        (installation.IsPerMachine ? " · All users" : " · Just for me");
                    TextBlock versionLabel = new TextBlock { Foreground = accentBrush, FontWeight = FontWeights.SemiBold, FontSize = 12,
                        Text = version, TextTrimming = TextTrimming.CharacterEllipsis, ToolTip = version, VerticalAlignment = VerticalAlignment.Center };
                    row.Children.Add(versionLabel);
                    string location = installation.InstallLocation ?? "Path unavailable";
                    TextBlock locationLabel = new TextBlock { Text = location, ToolTip = location, Foreground = Brushes.White, FontSize = 12,
                        TextTrimming = TextTrimming.CharacterEllipsis, Margin = new Thickness(6, 0, 6, 0), VerticalAlignment = VerticalAlignment.Center };
                    Grid.SetColumn(locationLabel, 1);
                    row.Children.Add(locationLabel);
                    TextBlock stateLabel = new TextBlock { Text = sameFolder ? "Selected" : !removable ? "Manual removal" : "Other install",
                        Foreground = !sameFolder && !removable ? warnText : ColorBrush("#96AEC6"), FontSize = 11.5,
                        TextAlignment = TextAlignment.Right, VerticalAlignment = VerticalAlignment.Center,
                        ToolTip = !sameFolder && !removable ? "Use Windows Installed apps to remove this installation." : null };
                    Grid.SetColumn(stateLabel, 2);
                    row.Children.Add(stateLabel);
                    existingInstallsList.Children.Add(row);
                }
                removeOtherInstallsCheck.Visibility = hasRemovableOther ? Visibility.Visible : Visibility.Collapsed;
                existingInstallsNote.Visibility = hasOther ? Visibility.Visible : Visibility.Collapsed;
                removeOtherInstallsCheck.IsEnabled = hasRemovableOther;
                if (!hasRemovableOther) removeOtherInstallsCheck.IsChecked = false;
                existingInstallsNote.Text = hasConflictingOther
                    ? "Conflicting registrations may be replaced."
                    : "Other installations may be kept.";
            };

            Action refreshScopeButtons = delegate
            {
                Brush activeBg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#2438BDF8"));
                Brush activeBorder = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#38BDF8"));
                Brush idleBg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#132030"));
                Brush idleBorder = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#23374E"));
                Brush activeFg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#EAF2FB"));
                Brush idleFg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#9FB4CA"));

                scopeUserBtn.Background = installAllUsers ? idleBg : activeBg;
                scopeUserBtn.BorderBrush = installAllUsers ? idleBorder : activeBorder;
                scopeUserBtn.Foreground = installAllUsers ? idleFg : activeFg;
                scopeUserBtn.Content = installAllUsers ? "○  Just for me" : "●  Just for me";

                scopeAllBtn.Background = installAllUsers ? activeBg : idleBg;
                scopeAllBtn.BorderBrush = installAllUsers ? activeBorder : idleBorder;
                scopeAllBtn.Foreground = installAllUsers ? activeFg : idleFg;
                scopeAllBtn.Content = installAllUsers ? "●  All users (Admin)" : "○  All users (Admin)";
            };

            Action refreshInstallEnabled = delegate
            {
                string err = ValidateInstallFolder(pathBox.Text);
                if (!string.IsNullOrEmpty(err))
                {
                    pathError.Text = err;
                    pathError.Visibility = Visibility.Visible;
                    installBtn.IsEnabled = false;
                    return;
                }
                pathError.Text = "";
                pathError.Visibility = Visibility.Collapsed;

                if (requiresOverrideConfirm && confirmOverrideCheck.IsChecked != true)
                {
                    installBtn.IsEnabled = false;
                    return;
                }
                installBtn.IsEnabled = true;
            };

            Action<int> setStep = delegate(int step)
            {
                Brush activePillBg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#2638BDF8"));
                Brush activePillFg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#7DD3FC"));
                Brush donePillBg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#162538"));
                Brush donePillFg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#CBD5E1"));
                Brush idlePillBg = Brushes.Transparent;
                Brush idlePillFg = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#6D8299"));

                Border[] pills = new Border[] { step1Pill, step2Pill, step3Pill };
                TextBlock[] labels = new TextBlock[] { step1Text, step2Text, step3Text };
                for (int i = 0; i < 3; i++)
                {
                    int idx = i + 1;
                    if (idx == step)
                    {
                        pills[i].Background = activePillBg;
                        labels[i].Foreground = activePillFg;
                    }
                    else if (idx < step)
                    {
                        pills[i].Background = donePillBg;
                        labels[i].Foreground = donePillFg;
                    }
                    else
                    {
                        pills[i].Background = idlePillBg;
                        labels[i].Foreground = idlePillFg;
                    }
                }

                pageSetup.Visibility = step == 1 ? Visibility.Visible : Visibility.Collapsed;
                pageInstalling.Visibility = step == 2 ? Visibility.Visible : Visibility.Collapsed;
                pageDone.Visibility = step == 3 ? Visibility.Visible : Visibility.Collapsed;
            };

            Action<double> setProgress = delegate(double fraction)
            {
                double clamped = Math.Max(0.0, Math.Min(1.0, fraction));
                installProgress.IsIndeterminate = false;
                installProgress.Value = clamped * 100.0;
                installPercent.Text = string.Format("{0}%", (int)Math.Round(clamped * 100.0));
            };

            refreshScopeButtons();
            refreshInstallEnabled();
            setStep(1);

            dragHeader.MouseLeftButtonDown += delegate(object sender, MouseButtonEventArgs e)
            {
                if (e.ButtonState == MouseButtonState.Pressed)
                {
                    try { win.DragMove(); } catch { }
                }
            };

            minBtn.Click += delegate { win.WindowState = WindowState.Minimized; };
            closeBtn.Click += delegate
            {
                if (!isInstalling) win.Close();
            };
            cancelBtn.Click += delegate
            {
                if (!isInstalling) win.Close();
            };

            refreshExistingInstalls();
            win.Loaded += delegate { installBtn.Focus(); };

            scopeUserBtn.Click += delegate
            {
                installAllUsers = false;
                pathBox.Text = DefaultInstallDir(false);
                refreshScopeButtons();
                refreshInstallEnabled();
            };

            scopeAllBtn.Click += delegate
            {
                installAllUsers = true;
                pathBox.Text = DefaultInstallDir(true);
                refreshScopeButtons();
                refreshInstallEnabled();
            };

            pathBox.TextChanged += delegate
            {
                refreshExistingInstalls();
                refreshInstallEnabled();
            };

            confirmOverrideCheck.Checked += delegate { refreshInstallEnabled(); };
            confirmOverrideCheck.Unchecked += delegate { refreshInstallEnabled(); };

            browseBtn.Click += delegate
            {
                IntPtr hwnd = new System.Windows.Interop.WindowInteropHelper(win).Handle;
                string picked = ModernFolderPicker.PickFolder(hwnd, pathBox.Text);
                if (!string.IsNullOrWhiteSpace(picked))
                {
                    string normalized = picked.TrimEnd('\\', '/');
                    if (!normalized.EndsWith(BuildConfig.ProductName, StringComparison.OrdinalIgnoreCase))
                    {
                        normalized = Path.Combine(normalized, BuildConfig.ProductName);
                    }
                    pathBox.Text = normalized;
                    refreshInstallEnabled();
                }
            };

            installBtn.Click += delegate
            {
                string folderError = ValidateInstallFolder(pathBox.Text);
                if (!string.IsNullOrEmpty(folderError))
                {
                    refreshInstallEnabled();
                    return;
                }

                string targetDir = Path.GetFullPath(pathBox.Text.Trim()).TrimEnd('\\', '/');
                bool perMachine = installAllUsers;
                List<ExistingInstallInfo> toRemove = new List<ExistingInstallInfo>();
                List<string> replacementPaths = new List<string>();
                foreach (ExistingInstallInfo installation in installations)
                {
                    if (RegistryProbe.SamePath(installation.InstallLocation, targetDir)) continue;
                    if (removeOtherInstallsCheck.IsChecked == true && installation.CanUninstall && ValidateInstallFolder(installation.InstallLocation) == null)
                        toRemove.Add(installation);
                    else if (ReplacedBySetup(installation, perMachine))
                    {
                        if (!string.IsNullOrEmpty(installation.InstallLocation) && ValidateInstallFolder(installation.InstallLocation) != null)
                        {
                            pathError.Text = "Setup cannot safely replace the installation at " + installation.InstallLocation + ". Its folder may contain user data.";
                            pathError.Visibility = Visibility.Visible;
                            return;
                        }
                        replacementPaths.Add(installation.InstallLocation ?? "Unknown folder");
                    }
                }
                if (!_previewMode && replacementPaths.Count > 0 && MessageBox.Show(win,
                    "The following existing registrations may be replaced by Windows setup because they conflict with the selected installation scope:\n\n" +
                    string.Join("\n", replacementPaths.ToArray()) + "\n\nContinue with the normal installation? Your library data will be kept.",
                    "Existing installations", MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No) != MessageBoxResult.Yes)
                    return;
                isInstalling = true;
                closeBtn.IsEnabled = false;
                setStep(2);
                setProgress(0.05);
                installHeadline.Text = isUpgrade ? "Upgrading Rhythm Dock..." : "Installing Rhythm Dock...";
                installSub.Text = "Preparing setup files...";

                DispatcherTimer pulseTimer = new DispatcherTimer();
                double visualProgress = 0.05;
                int tickCount = 0;

                if (_previewMode)
                {
                    pulseTimer.Interval = TimeSpan.FromMilliseconds(45);
                    pulseTimer.Tick += delegate
                    {
                        tickCount++;
                        visualProgress = Math.Min(1.0, visualProgress + 0.03);
                        setProgress(visualProgress);
                        if (visualProgress < 0.35) installSub.Text = "Extracting Rhythm Dock package...";
                        else if (visualProgress < 0.72) installSub.Text = "Copying program files to " + targetDir;
                        else if (visualProgress < 0.95) installSub.Text = "Registering shortcuts and audio formats...";
                        else
                        {
                            pulseTimer.Stop();
                            isInstalling = false;
                            closeBtn.IsEnabled = true;
                            doneLocation.Text = "Installed in: " + targetDir;
                            setStep(3);
                        }
                    };
                    pulseTimer.Start();
                    return;
                }

                ThreadPool.QueueUserWorkItem(delegate
                {
                    string payloadPath = null;
                    string failureMessage = null;
                    try
                    {
                        payloadPath = PayloadExtractor.ExtractToTemp(_selfExePath, delegate(double frac)
                        {
                            double mapped = 0.05 + frac * 0.30;
                            win.Dispatcher.BeginInvoke(new Action(delegate
                            {
                                if (mapped > visualProgress)
                                {
                                    visualProgress = mapped;
                                    setProgress(visualProgress);
                                }
                                installSub.Text = "Extracting setup payload...";
                            }));
                        });

                        if (string.IsNullOrEmpty(payloadPath))
                        {
                            throw new InvalidOperationException("Installer payload is missing or corrupted.");
                        }

                        foreach (ExistingInstallInfo installation in toRemove)
                        {
                            win.Dispatcher.Invoke(new Action(delegate
                            {
                                installProgress.IsIndeterminate = true;
                                installPercent.Text = "Working…";
                                installHeadline.Text = "Removing existing Rhythm Dock...";
                                installSub.Text = "Uninstalling " + installation.InstallLocation;
                            }));
                            RemoveExistingInstall(installation);
                        }

                        win.Dispatcher.BeginInvoke(new Action(delegate
                        {
                            installProgress.IsIndeterminate = true;
                            installPercent.Text = "Working…";
                            installHeadline.Text = "Installing Rhythm Dock...";
                            installSub.Text = perMachine
                                ? "Waiting for administrator permission..."
                                : "Installing Rhythm Dock to " + targetDir + "...";
                        }));

                        StringBuilder argsBuilder = new StringBuilder();
                        argsBuilder.Append("/S ");
                        argsBuilder.Append(perMachine ? "/allusers " : "/currentuser ");
                        if (isUpgrade) argsBuilder.Append("--updated ");
                        // electron-builder overrides NSIS's built-in /D handling with StdUtils.
                        // Quote the whole argument so paths containing spaces stay intact.
                        argsBuilder.Append(QuoteArgIfNeeded("/D=" + targetDir));

                        ProcessStartInfo psi = new ProcessStartInfo();
                        psi.FileName = payloadPath;
                        psi.Arguments = argsBuilder.ToString();
                        if (perMachine)
                        {
                            psi.UseShellExecute = true;
                            psi.Verb = "runas";
                            psi.WindowStyle = ProcessWindowStyle.Hidden;
                        }
                        else
                        {
                            psi.UseShellExecute = false;
                            psi.CreateNoWindow = true;
                        }

                        using (Process proc = Process.Start(psi))
                        {
                            if (proc == null)
                            {
                                throw new InvalidOperationException("Could not start the installer engine.");
                            }
                            proc.WaitForExit();
                            if (proc.ExitCode != 0)
                            {
                                throw new InvalidOperationException("Setup exited with code " + proc.ExitCode + ". Make sure Rhythm Dock is closed and try again.");
                            }
                        }
                    }
                    catch (Win32Exception ex)
                    {
                        if (ex.NativeErrorCode == 1223)
                        {
                            failureMessage = "Administrator permission was cancelled. Click Install again to approve it, or change the installation scope or optional removal choice.";
                        }
                        else
                        {
                            failureMessage = ex.Message;
                        }
                    }
                    catch (Exception ex)
                    {
                        failureMessage = ex.Message;
                    }
                    finally
                    {
                        PayloadExtractor.CleanupTemp(payloadPath);
                    }

                    win.Dispatcher.BeginInvoke(new Action(delegate
                    {
                        pulseTimer.Stop();
                        isInstalling = false;
                        closeBtn.IsEnabled = true;

                        if (!string.IsNullOrEmpty(failureMessage))
                        {
                            installations = RegistryProbe.DetectAll();
                            refreshExistingInstalls();
                            setStep(1);
                            pathError.Text = failureMessage;
                            pathError.Visibility = Visibility.Visible;
                            return;
                        }

                        setProgress(1.0);
                        doneLocation.Text = "Installed in: " + targetDir;
                        setStep(3);
                    }));
                });
            };

            finishBtn.Click += delegate
            {
                if (!_previewMode && launchCheck.IsChecked == true)
                {
                    try
                    {
                        string targetDir = Path.GetFullPath(pathBox.Text.Trim()).TrimEnd('\\', '/');
                        string exe = Path.Combine(targetDir, BuildConfig.ExeName);
                        if (File.Exists(exe))
                        {
                            ProcessStartInfo psi = new ProcessStartInfo(exe);
                            psi.WorkingDirectory = targetDir;
                            psi.UseShellExecute = true;
                            Process.Start(psi);
                        }
                    }
                    catch
                    {
                        // Do not block closing finish screen if launch fails
                    }
                }
                win.Close();
            };

            if (_previewMode && _previewPage == "progress")
            {
                setStep(2);
                installProgress.IsIndeterminate = true;
                installPercent.Text = "Working…";
                installSub.Text = "Copying program files to " + pathBox.Text;
            }
            else if (_previewMode && _previewPage == "done")
            {
                doneLocation.Text = "Installed in: " + pathBox.Text;
                setStep(3);
            }
            return win;
        }

        private static string GetWindowXaml()
        {
            return @"
<Window xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation'
        xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'
        Title='Rhythm Dock Setup'
        Width='790' Height='650'
        WindowStartupLocation='CenterScreen'
        WindowStyle='None'
        AllowsTransparency='True'
        Background='Transparent'
        ResizeMode='NoResize'
        FontFamily='Segoe UI' FontSize='13' TextOptions.TextFormattingMode='Display'
        UseLayoutRounding='True'
        SnapsToDevicePixels='True'>
  <Window.Resources>
    <Style x:Key='ModernProgress' TargetType='ProgressBar'>
      <Setter Property='Height' Value='10'/>
      <Setter Property='Template'>
        <Setter.Value>
          <ControlTemplate TargetType='ProgressBar'>
            <Grid ClipToBounds='True'>
              <Border Name='PART_Track' Background='#21364B' CornerRadius='5'/>
              <Border Name='PART_Indicator' HorizontalAlignment='Left' Background='#38BDF8' CornerRadius='5'/>
              <Border Name='Pulse' Visibility='Collapsed' Width='136' HorizontalAlignment='Left' Background='#38BDF8' CornerRadius='5'>
                <Border.RenderTransform><TranslateTransform x:Name='Slide' X='0'/></Border.RenderTransform>
              </Border>
            </Grid>
            <ControlTemplate.Triggers>
              <Trigger Property='IsIndeterminate' Value='True'>
                <Setter TargetName='PART_Indicator' Property='Visibility' Value='Collapsed'/>
                <Setter TargetName='Pulse' Property='Visibility' Value='Visible'/>
                <Trigger.EnterActions><BeginStoryboard Name='PulseAnimation'><Storyboard RepeatBehavior='Forever' AutoReverse='True'>
                  <DoubleAnimation Storyboard.TargetName='Slide' Storyboard.TargetProperty='X' From='0' To='460' Duration='0:0:1.6'/>
                </Storyboard></BeginStoryboard></Trigger.EnterActions>
                <Trigger.ExitActions><StopStoryboard BeginStoryboardName='PulseAnimation'/></Trigger.ExitActions>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key='TitleIconButton' TargetType='Button'>
      <Setter Property='Width' Value='30'/>
      <Setter Property='Height' Value='28'/>
      <Setter Property='Background' Value='Transparent'/>
      <Setter Property='Foreground' Value='#9FB4CA'/>
      <Setter Property='BorderThickness' Value='0'/>
      <Setter Property='Cursor' Value='Hand'/>
      <Setter Property='Template'>
        <Setter.Value>
          <ControlTemplate TargetType='Button'>
            <Border x:Name='bg' Background='{TemplateBinding Background}' CornerRadius='7'>
              <ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property='IsMouseOver' Value='True'>
                <Setter TargetName='bg' Property='Background' Value='#228CBEFF'/>
                <Setter Property='Foreground' Value='#EAF2FB'/>
              </Trigger>
              <Trigger Property='IsEnabled' Value='False'>
                <Setter Property='Opacity' Value='0.35'/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key='CloseIconButton' TargetType='Button' BasedOn='{StaticResource TitleIconButton}'>
      <Setter Property='Template'>
        <Setter.Value>
          <ControlTemplate TargetType='Button'>
            <Border x:Name='bg' Background='{TemplateBinding Background}' CornerRadius='7'>
              <ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property='IsMouseOver' Value='True'>
                <Setter TargetName='bg' Property='Background' Value='#E11D48'/>
                <Setter Property='Foreground' Value='#FFFFFF'/>
              </Trigger>
              <Trigger Property='IsEnabled' Value='False'>
                <Setter Property='Opacity' Value='0.35'/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key='PrimaryButton' TargetType='Button'>
      <Setter Property='Background' Value='#38BDF8'/>
      <Setter Property='Foreground' Value='#06131D'/>
      <Setter Property='FontWeight' Value='SemiBold'/>
      <Setter Property='FontSize' Value='14'/>
      <Setter Property='Padding' Value='20,9'/>
      <Setter Property='Cursor' Value='Hand'/>
      <Setter Property='BorderThickness' Value='0'/>
      <Setter Property='Template'>
        <Setter.Value>
          <ControlTemplate TargetType='Button'>
            <Border x:Name='bd' Background='{TemplateBinding Background}' CornerRadius='9' Padding='{TemplateBinding Padding}'>
              <ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property='IsMouseOver' Value='True'>
                <Setter TargetName='bd' Property='Background' Value='#7DD3FC'/>
              </Trigger>
              <Trigger Property='IsPressed' Value='True'>
                <Setter TargetName='bd' Property='Background' Value='#0EA5E9'/>
              </Trigger>
              <Trigger Property='IsEnabled' Value='False'>
                <Setter TargetName='bd' Property='Background' Value='#1B2B3D'/>
                <Setter Property='Foreground' Value='#60768E'/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key='SecondaryButton' TargetType='Button'>
      <Setter Property='Background' Value='#142233'/>
      <Setter Property='Foreground' Value='#EAF2FB'/>
      <Setter Property='BorderBrush' Value='#253A52'/>
      <Setter Property='BorderThickness' Value='1'/>
      <Setter Property='FontWeight' Value='Medium'/>
      <Setter Property='FontSize' Value='12.5'/>
      <Setter Property='Padding' Value='15,9'/>
      <Setter Property='Cursor' Value='Hand'/>
      <Setter Property='Template'>
        <Setter.Value>
          <ControlTemplate TargetType='Button'>
            <Border x:Name='bd' Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='{TemplateBinding BorderThickness}' CornerRadius='8' Padding='{TemplateBinding Padding}'>
              <ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property='IsMouseOver' Value='True'>
                <Setter TargetName='bd' Property='Background' Value='#1C3047'/>
                <Setter TargetName='bd' Property='BorderBrush' Value='#38BDF8'/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key='ScopeButton' TargetType='Button'>
      <Setter Property='Background' Value='#132030'/>
      <Setter Property='Foreground' Value='#9FB4CA'/>
      <Setter Property='BorderBrush' Value='#23374E'/>
      <Setter Property='BorderThickness' Value='1'/>
      <Setter Property='FontSize' Value='12.5'/>
      <Setter Property='FontWeight' Value='SemiBold'/>
      <Setter Property='Padding' Value='12,9'/>
      <Setter Property='Cursor' Value='Hand'/>
      <Setter Property='Template'>
        <Setter.Value>
          <ControlTemplate TargetType='Button'>
            <Border x:Name='bd' Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='{TemplateBinding BorderThickness}' CornerRadius='9' Padding='{TemplateBinding Padding}'>
              <ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property='IsMouseOver' Value='True'>
                <Setter TargetName='bd' Property='Opacity' Value='0.94'/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key='ModernCheckBox' TargetType='CheckBox'>
      <Setter Property='Foreground' Value='#EAF2FB'/>
      <Setter Property='FontSize' Value='12.5'/>
      <Setter Property='Cursor' Value='Hand'/>
      <Setter Property='Template'>
        <Setter.Value>
          <ControlTemplate TargetType='CheckBox'>
            <StackPanel Orientation='Horizontal' VerticalAlignment='Center'>
              <Border x:Name='box' Width='18' Height='18' CornerRadius='5' Background='#0E1926' BorderBrush='#35506E' BorderThickness='1.5' Margin='0,0,9,0'>
                <Path x:Name='check' Data='M 3.5,8.5 L 7,12 L 13.5,4.5' Stroke='#06131D' StrokeThickness='2.2' StrokeStartLineCap='Round' StrokeEndLineCap='Round' Visibility='Collapsed'/>
              </Border>
              <ContentPresenter VerticalAlignment='Center'/>
            </StackPanel>
            <ControlTemplate.Triggers>
              <Trigger Property='IsChecked' Value='True'>
                <Setter TargetName='box' Property='Background' Value='#38BDF8'/>
                <Setter TargetName='box' Property='BorderBrush' Value='#38BDF8'/>
                <Setter TargetName='check' Property='Visibility' Value='Visible'/>
              </Trigger>
              <Trigger Property='IsMouseOver' Value='True'>
                <Setter TargetName='box' Property='BorderBrush' Value='#38BDF8'/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
  </Window.Resources>

  <!-- Outer shadow margin -->
  <Border Margin='14' CornerRadius='16' BorderThickness='1' BorderBrush='#243A52'>
    <Border.Background>
      <LinearGradientBrush StartPoint='0,0' EndPoint='1,1'>
        <GradientStop Color='#101B2B' Offset='0'/>
        <GradientStop Color='#0D1520' Offset='0.55'/>
        <GradientStop Color='#091019' Offset='1'/>
      </LinearGradientBrush>
    </Border.Background>
    <Border.Effect>
      <DropShadowEffect BlurRadius='24' ShadowDepth='6' Opacity='0.55' Color='#000000'/>
    </Border.Effect>

    <Grid>
      <!-- Ambient Ocean cyan glow accent -->
      <Border CornerRadius='16' IsHitTestVisible='False' Opacity='0.5'>
        <Border.Background>
          <RadialGradientBrush Center='0.14,0.06' GradientOrigin='0.14,0.06' RadiusX='0.68' RadiusY='0.48'>
            <GradientStop Color='#3A38BDF8' Offset='0'/>
            <GradientStop Color='#0038BDF8' Offset='1'/>
          </RadialGradientBrush>
        </Border.Background>
      </Border>

      <Grid Margin='30,18,30,19'>
        <Grid.RowDefinitions>
          <RowDefinition Height='Auto'/>
          <RowDefinition Height='Auto'/>
          <RowDefinition Height='*'/>
        </Grid.RowDefinitions>

        <!-- Custom Title Bar -->
        <Border Name='DragHeader' Grid.Row='0' Background='Transparent' Padding='0,0,0,12'>
          <Grid>
            <Grid.ColumnDefinitions>
              <ColumnDefinition Width='*'/>
              <ColumnDefinition Width='Auto'/>
            </Grid.ColumnDefinitions>
            <StackPanel Orientation='Horizontal' VerticalAlignment='Center'>
              <!-- Vector Rhythm Dock Vinyl Logo -->
              <Border Width='42' Height='42' CornerRadius='11' Margin='0,0,11,0'>
                <Border.Background>
                  <LinearGradientBrush StartPoint='0,0' EndPoint='0,1'>
                    <GradientStop Color='#1DB954' Offset='0'/>
                    <GradientStop Color='#0D7A36' Offset='1'/>
                  </LinearGradientBrush>
                </Border.Background>
                <Grid>
                  <Ellipse Width='21' Height='21' Fill='#121212'/>
                  <Ellipse Width='14.5' Height='14.5' Stroke='#33FFFFFF' StrokeThickness='0.9'/>
                  <Ellipse Width='6.8' Height='6.8' Fill='#1DB954'/>
                  <Ellipse Width='2.3' Height='2.3' Fill='#121212'/>
                </Grid>
              </Border>
              <StackPanel VerticalAlignment='Center'>
                <StackPanel Orientation='Horizontal' VerticalAlignment='Center'>
                  <TextBlock Text='Rhythm Dock' Foreground='#EAF2FB' FontSize='19' FontWeight='Bold'/>
                  <Border Background='#17273A' BorderBrush='#28415C' BorderThickness='1' CornerRadius='10' Padding='7,2' Margin='8,0,0,0' VerticalAlignment='Center'>
                    <TextBlock Name='VersionBadge' Text='Version' Foreground='#7DD3FC' FontSize='10.5' FontWeight='SemiBold'/>
                  </Border>
                </StackPanel>
                <TextBlock Text='Desktop music player · Windows setup' Foreground='#AABDD2' FontSize='13'/>
              </StackPanel>
            </StackPanel>

            <StackPanel Grid.Column='1' Orientation='Horizontal' VerticalAlignment='Top'>
              <Button Name='MinBtn' Style='{StaticResource TitleIconButton}' Content='—' FontSize='11' ToolTip='Minimize' Margin='0,0,4,0'/>
              <Button Name='CloseBtn' Style='{StaticResource CloseIconButton}' Content='✕' FontSize='11' ToolTip='Close'/>
            </StackPanel>
          </Grid>
        </Border>

        <!-- Step Indicator Pills -->
        <Border Grid.Row='1' BorderBrush='#1C2E43' BorderThickness='0,1,0,1' Padding='0,7' Margin='0,0,0,14'>
          <StackPanel Orientation='Horizontal'>
            <Border Name='Step1Pill' CornerRadius='8' Padding='12,4' Margin='0,0,8,0'>
              <TextBlock Name='Step1Text' Text='1. Setup' FontSize='13' FontWeight='SemiBold'/>
            </Border>
            <Border Name='Step2Pill' CornerRadius='8' Padding='12,4' Margin='0,0,8,0'>
              <TextBlock Name='Step2Text' Text='2. Installing' FontSize='13' FontWeight='SemiBold'/>
            </Border>
            <Border Name='Step3Pill' CornerRadius='8' Padding='12,4'>
              <TextBlock Name='Step3Text' Text='3. Ready' FontSize='13' FontWeight='SemiBold'/>
            </Border>
          </StackPanel>
        </Border>

        <!-- PAGE 1: SETUP -->
        <Grid Name='PageSetup' Grid.Row='2'>
          <Grid.RowDefinitions>
            <RowDefinition Height='*'/>
            <RowDefinition Height='Auto'/>
          </Grid.RowDefinitions>

          <Viewbox Name='SetupFit' Grid.Row='0' Stretch='Uniform' StretchDirection='DownOnly' HorizontalAlignment='Left' VerticalAlignment='Top'>
            <StackPanel Width='700' Name='SetupContent'>
              <TextBlock Text='Install Rhythm Dock' Foreground='#F1F6FC' FontSize='22' FontWeight='SemiBold' Margin='0,0,0,9'/>
              <!-- Version Status / Warning Banner -->
              <Border Name='StatusCard' CornerRadius='10' BorderThickness='1' Padding='11,8' Margin='0,0,0,11'>
                <StackPanel>
                  <TextBlock Name='StatusTitle' FontSize='13' FontWeight='SemiBold' TextWrapping='Wrap'/>
                  <TextBlock Name='StatusBody' Foreground='#C7D8EB' FontSize='13' Margin='0,4,0,0' TextWrapping='Wrap'/>
                  <CheckBox Name='ConfirmOverrideCheck' Style='{StaticResource ModernCheckBox}' Margin='0,5,0,0' Visibility='Collapsed'/>
                </StackPanel>
              </Border>

              <!-- Install Scope -->
              <TextBlock Text='Install for' Foreground='#AABDD2' FontSize='13' FontWeight='SemiBold' Margin='0,0,0,5'/>
              <Grid Margin='0,0,0,10'>
                <Grid.ColumnDefinitions>
                  <ColumnDefinition Width='*'/>
                  <ColumnDefinition Width='10'/>
                  <ColumnDefinition Width='*'/>
                </Grid.ColumnDefinitions>
                <Button Name='ScopeUserBtn' Grid.Column='0' Style='{StaticResource ScopeButton}' Content='Just for me (Recommended)'/>
                <Button Name='ScopeAllBtn' Grid.Column='2' Style='{StaticResource ScopeButton}' Content='All users (Admin)'/>
              </Grid>

              <!-- Install Location -->
              <TextBlock Text='Installation folder' Foreground='#AABDD2' FontSize='13' FontWeight='SemiBold' Margin='0,0,0,5'/>
              <Grid>
                <Grid.ColumnDefinitions>
                  <ColumnDefinition Width='*'/>
                  <ColumnDefinition Width='8'/>
                  <ColumnDefinition Width='Auto'/>
                </Grid.ColumnDefinitions>
                <Border Grid.Column='0' Background='#0A111B' BorderBrush='#253A52' BorderThickness='1' CornerRadius='8' Padding='10,5'>
                  <TextBox Name='PathBox' Background='Transparent' Foreground='#EAF2FB' CaretBrush='#38BDF8' BorderThickness='0' FontSize='13' VerticalContentAlignment='Center'/>
                </Border>
                <Button Name='BrowseBtn' Grid.Column='2' Style='{StaticResource SecondaryButton}' Content='Browse...'/>
              </Grid>
              <TextBlock Name='PathError' Foreground='#FB7185' FontSize='13' Margin='0,7,0,0' TextWrapping='Wrap' Visibility='Collapsed'/>

              <Border Name='ExistingInstallsCard' Background='#111E2D' BorderBrush='#34516E' BorderThickness='1' CornerRadius='9' Padding='10,8' Margin='0,10,0,0' Visibility='Collapsed'>
                <StackPanel>
                  <TextBlock Text='Existing installations' Foreground='#EAF2FB' FontSize='13' FontWeight='SemiBold' Margin='0,0,0,5'/>
                  <StackPanel Name='ExistingInstallsList'/>
                  <CheckBox Name='RemoveOtherInstallsCheck' Style='{StaticResource ModernCheckBox}' Margin='0,3,0,3'>
                    <TextBlock Text='Remove other installations first (recommended)' TextWrapping='Wrap'/>
                  </CheckBox>
                  <TextBlock Name='ExistingInstallsNote' Foreground='#96AEC6' FontSize='12' TextWrapping='Wrap'/>
                </StackPanel>
              </Border>

            </StackPanel>
          </Viewbox>

          <Border Grid.Row='1' BorderBrush='#1B2C40' BorderThickness='0,1,0,0' Padding='0,12,0,0' Margin='0,8,0,0'>
            <Grid>
              <Grid.ColumnDefinitions><ColumnDefinition Width='*'/><ColumnDefinition Width='Auto'/></Grid.ColumnDefinitions>
              <TextBlock Text='Library data stays in AppData.' Foreground='#9FB4CA' TextWrapping='Wrap' FontSize='13' VerticalAlignment='Center' Margin='0,0,12,0'/>
              <StackPanel Grid.Column='1' Orientation='Horizontal'>
                <Button Name='CancelBtn' Style='{StaticResource SecondaryButton}' Content='Cancel' Margin='0,0,10,0'/>
                <Button Name='InstallBtn' Style='{StaticResource PrimaryButton}' Content='Install Rhythm Dock'/>
              </StackPanel>
            </Grid>
          </Border>
        </Grid>

        <!-- PAGE 2: INSTALLING -->
        <Grid Name='PageInstalling' Grid.Row='2' Visibility='Collapsed'>
          <StackPanel VerticalAlignment='Center' Margin='10,0'>
            <Border Width='68' Height='68' CornerRadius='19' HorizontalAlignment='Center' Margin='0,0,0,18'>
              <Border.Background>
                <LinearGradientBrush StartPoint='0,0' EndPoint='0,1'>
                  <GradientStop Color='#38BDF8' Offset='0'/>
                  <GradientStop Color='#0284C7' Offset='1'/>
                </LinearGradientBrush>
              </Border.Background>
              <Border.Effect>
                <DropShadowEffect BlurRadius='24' ShadowDepth='0' Opacity='0.52' Color='#38BDF8'/>
              </Border.Effect>
              <Grid>
                <Ellipse Width='44' Height='44' Fill='#0D1520'/>
                <Ellipse Width='33' Height='33' Stroke='#38FFFFFF' StrokeThickness='1.2'/>
                <Ellipse Width='22' Height='22' Stroke='#28FFFFFF' StrokeThickness='1.1'/>
                <Ellipse Width='13' Height='13' Fill='#38BDF8'/>
                <Ellipse Width='4.5' Height='4.5' Fill='#0D1520'/>
              </Grid>
            </Border>

            <TextBlock Name='InstallHeadline' Text='Installing Rhythm Dock...' Foreground='#EAF2FB' FontSize='27' FontWeight='Bold' HorizontalAlignment='Center'/>
            <TextBlock Name='InstallSub' Text='Preparing setup files...' Foreground='#AABDD2' FontSize='14' HorizontalAlignment='Center' Margin='0,6,0,24' TextWrapping='Wrap' TextAlignment='Center'/>

            <Grid Name='InstallProgressGrid' Margin='0,0,0,8'>
              <ProgressBar Name='InstallProgress' Style='{StaticResource ModernProgress}' Value='5'/>
            </Grid>
            <ProgressBar Name='MaintenanceActivity' Style='{StaticResource ModernProgress}' IsIndeterminate='True' Visibility='Collapsed' Margin='0,12,0,0'/>
            <TextBlock Name='InstallPercent' Text='5%' Foreground='#7DD3FC' FontSize='14' FontWeight='SemiBold' HorizontalAlignment='Right'/>
          </StackPanel>
        </Grid>

        <!-- PAGE 3: DONE -->
        <Grid Name='PageDone' Grid.Row='2' Visibility='Collapsed'>
          <Grid.RowDefinitions>
            <RowDefinition Height='*'/>
            <RowDefinition Height='Auto'/>
          </Grid.RowDefinitions>

          <Viewbox Name='DoneFit' Grid.Row='0' Stretch='Uniform' StretchDirection='DownOnly' VerticalAlignment='Center'>
            <StackPanel Width='700' VerticalAlignment='Center'>
              <Border Width='60' Height='60' CornerRadius='30' Background='#2238BDF8' BorderBrush='#6638BDF8' BorderThickness='1.5' HorizontalAlignment='Center' Margin='0,8,0,16'>
                <Path Data='M 18,31 L 26,39 L 42,21' Stroke='#7DD3FC' StrokeThickness='3.2' StrokeStartLineCap='Round' StrokeEndLineCap='Round' StrokeLineJoin='Round'/>
              </Border>

              <TextBlock Name='DoneHeadline' Text='Rhythm Dock is ready' Foreground='#EAF2FB' FontSize='27' FontWeight='Bold' HorizontalAlignment='Center'/>
              <TextBlock Name='DoneLocation' Text='' Foreground='#9FB4CA' FontSize='13' HorizontalAlignment='Center' Margin='0,5,0,20' TextWrapping='Wrap' TextAlignment='Center'/>

              <Border Name='QuickTipsCard' Background='#122031' BorderBrush='#22374E' BorderThickness='1' CornerRadius='10' Padding='15,13' Margin='0,0,0,18'>
                <StackPanel>
                  <TextBlock Text='Get started' Foreground='#EAF2FB' FontSize='14' FontWeight='SemiBold' Margin='0,0,0,5'/>
                  <TextBlock Text='• Add music in Settings → Library' Foreground='#C7D8EB' FontSize='14' Margin='0,3' TextWrapping='Wrap'/>
                  <TextBlock Text='• Ctrl+Alt+Space opens quick search' Foreground='#C7D8EB' FontSize='14' Margin='0,3' TextWrapping='Wrap'/>
                  <TextBlock Text='• Minimize to tray for background playback' Foreground='#C7D8EB' FontSize='14' Margin='0,3' TextWrapping='Wrap'/>
                </StackPanel>
              </Border>

              <Border Name='MaintenanceSummary' Background='#142D29' BorderBrush='#305747' BorderThickness='1' CornerRadius='12' Padding='18' Margin='0,0,0,18' Visibility='Collapsed'>
                <StackPanel>
                  <TextBlock Name='MaintenanceSummaryTitle' Foreground='#D6F5E0' FontSize='16' FontWeight='SemiBold'/>
                  <TextBlock Name='MaintenanceSummaryDetail' Foreground='#B9D5C9' FontSize='14' TextWrapping='Wrap' Margin='0,6,0,0'/>
                </StackPanel>
              </Border>
              <CheckBox Name='LaunchCheck' Style='{StaticResource ModernCheckBox}' Content='Launch Rhythm Dock now' IsChecked='True' HorizontalAlignment='Left' Margin='2,0,0,6'/>
            </StackPanel>
          </Viewbox>

          <Border Grid.Row='1' BorderBrush='#1B2C40' BorderThickness='0,1,0,0' Padding='0,12,0,0' Margin='0,8,0,0'>
            <Button Name='FinishBtn' Style='{StaticResource PrimaryButton}' Content='Finish' HorizontalAlignment='Right' MinWidth='116'/>
          </Border>
        </Grid>
      </Grid>
    </Grid>
  </Border>
</Window>";
        }
    }
}
