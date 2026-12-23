using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Threading;

namespace RhythmDockInstaller
{
    public partial class Program
    {
        private static Window BuildUninstallWindow()
        {
            string xaml = GetWindowXaml();
            int start = xaml.IndexOf("<!-- PAGE 1: SETUP -->", StringComparison.Ordinal);
            int end = xaml.IndexOf("<!-- PAGE 2: INSTALLING -->", StringComparison.Ordinal);
            xaml = xaml.Substring(0, start) + UninstallOptionsXaml + xaml.Substring(end);
            xaml = xaml.Replace("Rhythm Dock Setup", "Rhythm Dock Uninstall")
                .Replace("Desktop music player · Windows setup", "Desktop music player · Uninstall")
                .Replace("1. Setup", "1. Options").Replace("2. Installing", "2. Removing").Replace("3. Ready", "3. Complete");
            Window win = (Window)XamlReader.Parse(xaml);
            win.MaxHeight = SystemParameters.WorkArea.Height;
            win.MaxWidth = SystemParameters.WorkArea.Width;
            ((TextBlock)win.FindName("VersionBadge")).Text = "v" + BuildConfig.Version;
            Grid options = (Grid)win.FindName("PageSetup");
            Grid progress = (Grid)win.FindName("PageInstalling");
            Grid done = (Grid)win.FindName("PageDone");
            CheckBox deleteData = (CheckBox)win.FindName("DeleteDataCheck");
            TextBlock status = (TextBlock)win.FindName("DataStatus");
            TextBlock error = (TextBlock)win.FindName("UninstallError");
            Button close = (Button)win.FindName("CloseBtn");
            Button remove = (Button)win.FindName("UninstallBtn");
            TextBlock headline = (TextBlock)win.FindName("InstallHeadline");
            TextBlock sub = (TextBlock)win.FindName("InstallSub");
            TextBlock doneHeadline = (TextBlock)win.FindName("DoneHeadline");
            TextBlock doneLocation = (TextBlock)win.FindName("DoneLocation");
            Border dataCard = (Border)win.FindName("DataCard");
            ProgressBar activity = (ProgressBar)win.FindName("MaintenanceActivity");
            ((Grid)win.FindName("InstallProgressGrid")).Visibility = Visibility.Collapsed;
            ((TextBlock)win.FindName("InstallPercent")).Visibility = Visibility.Collapsed;
            ((Border)win.FindName("QuickTipsCard")).Visibility = Visibility.Collapsed;
            ((CheckBox)win.FindName("LaunchCheck")).Visibility = Visibility.Collapsed;
            ((TextBlock)win.FindName("UninstallLocation")).Text = _uninstallLocation;
            ((TextBlock)win.FindName("DataLocation")).Text = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "RhythmDock");

            bool removing = false;
            bool confirmed = false;
            Action<int> showPage = delegate(int step)
            {
                options.Visibility = step == 1 ? Visibility.Visible : Visibility.Collapsed;
                progress.Visibility = step == 2 ? Visibility.Visible : Visibility.Collapsed;
                done.Visibility = step == 3 ? Visibility.Visible : Visibility.Collapsed;
                activity.Visibility = step == 2 ? Visibility.Visible : Visibility.Collapsed;
                for (int i = 1; i <= 3; i++)
                {
                    ((Border)win.FindName("Step" + i + "Pill")).Background = ColorBrush(i == step ? "#1F3C54" : "#111C29");
                    ((TextBlock)win.FindName("Step" + i + "Text")).Foreground = ColorBrush(i == step ? "#A5E8FF" : i < step ? "#9DD9B0" : "#9AACC1");
                }
            };
            Action updateChoice = delegate
            {
                status.Text = confirmed ? "All Rhythm Dock data for this account will be deleted." : "Database, playlists, lyrics, backups and settings will be kept.";
                status.Foreground = ColorBrush(confirmed ? "#FDBA74" : "#86EFAC");
                dataCard.Background = ColorBrush(confirmed ? "#38252A" : "#142D29");
                dataCard.BorderBrush = ColorBrush(confirmed ? "#81505B" : "#305747");
                remove.Content = confirmed ? "Uninstall and delete data" : "Uninstall Rhythm Dock";
                remove.Background = ColorBrush(confirmed ? "#FCA5A5" : "#38BDF8");
            };
            deleteData.Checked += delegate
            {
                confirmed = (_previewMode && _previewPage == "delete") || ConfirmDataDeletion(win);
                if (!confirmed) deleteData.IsChecked = false;
                updateChoice();
            };
            deleteData.Unchecked += delegate { confirmed = false; updateChoice(); };
            close.Click += delegate { if (!removing) win.Close(); };
            ((Button)win.FindName("MinBtn")).Click += delegate { win.WindowState = WindowState.Minimized; };
            ((Button)win.FindName("UninstallCancelBtn")).Click += delegate { win.Close(); };
            ((Button)win.FindName("FinishBtn")).Click += delegate { win.Close(); };
            ((Border)win.FindName("DragHeader")).MouseLeftButtonDown += delegate { try { win.DragMove(); } catch { } };
            win.Closing += delegate(object sender, CancelEventArgs e) { if (removing) e.Cancel = true; };
            Action complete = delegate
            {
                removing = false;
                close.IsEnabled = true;
                doneHeadline.Text = "Rhythm Dock has been removed";
                doneLocation.Text = confirmed ? "Application files and saved Rhythm Dock data were deleted. Your music files remain available." : "Your library and settings are safe and will be available if you reinstall Rhythm Dock.";
                ((Border)win.FindName("MaintenanceSummary")).Visibility = Visibility.Visible;
                ((TextBlock)win.FindName("MaintenanceSummaryTitle")).Text = confirmed ? "Personal data deleted" : "Personal data kept";
                ((TextBlock)win.FindName("MaintenanceSummaryDetail")).Text = confirmed ? "Your original music files are still available." : "Saved data remains in " + Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "RhythmDock");
                showPage(3);
            };
            Action displayProgress = delegate
            {
                headline.Text = "Removing Rhythm Dock";
                sub.Text = confirmed ? "Removing application files and saved data…" : "Removing application files. Your personal data will be kept.";
                showPage(2);
            };
            remove.Click += delegate
            {
                error.Visibility = Visibility.Collapsed;
                string failure = _previewMode ? null : ValidateInstallFolder(_uninstallLocation);
                if (failure != null)
                {
                    error.Text = failure;
                    error.Visibility = Visibility.Visible;
                    return;
                }
                removing = true;
                close.IsEnabled = false;
                displayProgress();
                if (_previewMode)
                {
                    DispatcherTimer timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
                    timer.Tick += delegate { timer.Stop(); complete(); };
                    timer.Start();
                    return;
                }
                bool delete = confirmed;
                ThreadPool.QueueUserWorkItem(delegate
                {
                    string result = null;
                    try { RunUninstallEngine(_uninstallLocation, _uninstallAllUsers, delete); }
                    catch (Exception ex) { result = ex.Message; }
                    win.Dispatcher.BeginInvoke(new Action(delegate
                    {
                        if (result == null) complete();
                        else
                        {
                            removing = false;
                            close.IsEnabled = true;
                            error.Text = result;
                            error.Visibility = Visibility.Visible;
                            showPage(1);
                        }
                    }));
                });
            };
            deleteData.IsChecked = false;
            updateChoice();
            showPage(1);
            if (_previewMode && _previewPage == "progress") displayProgress();
            else if (_previewMode && _previewPage == "done") complete();
            else if (_previewMode && _previewPage == "delete") deleteData.IsChecked = true;
            else if (_previewMode && _previewPage == "confirm") win.Loaded += delegate { deleteData.IsChecked = true; };
            else win.Loaded += delegate { ((Button)win.FindName("UninstallCancelBtn")).Focus(); };
            return win;
        }

        private static Brush ColorBrush(string color)
        {
            return new SolidColorBrush((Color)ColorConverter.ConvertFromString(color));
        }

        private static void RunUninstallEngine(string location, bool allUsers, bool deleteData)
        {
            string original = Path.Combine(location, "Uninstall " + BuildConfig.ExeName);
            if (!File.Exists(original)) throw new InvalidOperationException("The uninstall engine was not found. Repair Rhythm Dock before trying again.");
            string tempDir = Path.Combine(Path.GetTempPath(), "RhythmDockUninstall-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tempDir);
            string copy = Path.Combine(tempDir, "Uninstall Rhythm Dock.exe");
            try
            {
                File.Copy(original, copy);
                ProcessStartInfo psi = new ProcessStartInfo(copy);
                psi.Arguments = "/S " + (deleteData ? "--delete-app-data " : "/KEEP_APP_DATA ") + (allUsers ? "/allusers" : "/currentuser") + " _?=" + location;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.WorkingDirectory = tempDir;
                using (Process proc = Process.Start(psi))
                {
                    if (proc == null) throw new InvalidOperationException("Unable to start the uninstall engine.");
                    proc.WaitForExit();
                    if (proc.ExitCode != 0 || File.Exists(Path.Combine(location, BuildConfig.ExeName)))
                        throw new InvalidOperationException("Rhythm Dock could not be completely removed. Close any running instances and try again. (Code " + proc.ExitCode + ")");
                }
            }
            finally { PayloadExtractor.CleanupTemp(copy); }
        }

        private static bool ConfirmDataDeletion(Window owner)
        {
            Window dialog = BuildDataDeletionDialog();
            dialog.Owner = owner;
            return dialog.ShowDialog() == true;
        }

        private static Window BuildDataDeletionDialog()
        {
            Window dialog = (Window)XamlReader.Parse(@"
<Window xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'
 Title='Confirm data deletion' Width='500' Height='310' WindowStartupLocation='CenterOwner' ResizeMode='NoResize'
 WindowStyle='None' Background='#121C2B' FontFamily='Segoe UI' ShowInTaskbar='False'>
 <Border BorderBrush='#5D3C35' BorderThickness='1' Padding='26'>
  <Grid>
   <Grid.RowDefinitions><RowDefinition Height='*'/><RowDefinition Height='Auto'/></Grid.RowDefinitions>
   <StackPanel>
    <Border Background='#40232A' CornerRadius='11' Width='44' Height='44' HorizontalAlignment='Left' Margin='0,0,0,15'>
     <TextBlock Text='!' FontSize='26' FontWeight='Bold' Foreground='#FDA4AF' TextAlignment='Center' VerticalAlignment='Center'/>
    </Border>
    <TextBlock Text='Permanently delete your data?' Foreground='#F5F7FC' FontSize='22' FontWeight='SemiBold'/>
    <TextBlock Text='Your database, playlists, saved lyrics, backups and settings will be deleted from this Windows account. This cannot be undone.' Foreground='#B9C9DA' FontSize='14' TextWrapping='Wrap' Margin='0,12,0,8' LineHeight='21'/>
    <TextBlock Text='Your original music files will be kept.' Foreground='#92A9BF' FontSize='13'/>
   </StackPanel>
   <StackPanel Grid.Row='1' Orientation='Horizontal' HorizontalAlignment='Right'>
    <Button Name='Keep' Content='Keep my data' Background='#C9F0FF' Foreground='#082134' FontSize='14' FontWeight='SemiBold' Padding='18,10' Margin='0,0,10,0' IsDefault='True'/>
    <Button Name='Delete' Content='Delete everything' Background='#80303B' Foreground='White' FontSize='14' FontWeight='SemiBold' Padding='18,10'/>
   </StackPanel>
  </Grid>
 </Border>
</Window>");
            ((Button)dialog.FindName("Keep")).Click += delegate { dialog.DialogResult = false; };
            ((Button)dialog.FindName("Delete")).Click += delegate { dialog.DialogResult = true; };
            dialog.Loaded += delegate { ((Button)dialog.FindName("Keep")).Focus(); };
            dialog.PreviewKeyDown += delegate(object sender, KeyEventArgs e) { if (e.Key == Key.Escape) dialog.DialogResult = false; };
            return dialog;
        }

        private const string UninstallOptionsXaml = @"
<Grid Name='PageSetup' Grid.Row='2'>
 <Grid.RowDefinitions><RowDefinition Height='*'/><RowDefinition Height='Auto'/></Grid.RowDefinitions>
 <Viewbox Name='SetupFit' Grid.Row='0' Stretch='Uniform' StretchDirection='DownOnly' HorizontalAlignment='Left' VerticalAlignment='Top'>
  <StackPanel Width='700' Name='SetupContent'>
   <TextBlock Text='Uninstall Rhythm Dock' FontSize='23' FontWeight='SemiBold' Foreground='#F1F6FC'/>
   <TextBlock Text='Choose what to remove.' Foreground='#AABDD2' FontSize='14' Margin='0,4,0,12'/>
   <Border CornerRadius='12' Background='#172638' BorderBrush='#30475E' BorderThickness='1' Padding='12' Margin='0,0,0,10'>
    <StackPanel>
     <TextBlock Text='Application files' Foreground='#F1F6FC' FontSize='14' FontWeight='SemiBold'/>
     <TextBlock Text='App files and shortcuts will be removed.' Foreground='#B9C9DA' TextWrapping='Wrap' Margin='0,4,0,5'/>
     <TextBlock Name='UninstallLocation' Foreground='#9FB4CA' TextWrapping='Wrap' FontSize='13'/>
    </StackPanel>
   </Border>
   <Border Name='DataCard' CornerRadius='12' Background='#142D29' BorderBrush='#305747' BorderThickness='1' Padding='12' Margin='0,0,0,10'>
    <StackPanel>
     <TextBlock Text='Personal data' Foreground='#D6F5E0' FontSize='14' FontWeight='SemiBold'/>
     <TextBlock Name='DataStatus' TextWrapping='Wrap' FontSize='14' Margin='0,4,0,5'/>
     <TextBlock Name='DataLocation' Foreground='#ADD1C2' FontSize='13' TextWrapping='Wrap'/>
    </StackPanel>
   </Border>
   <Border Background='#231D28' BorderBrush='#51404C' BorderThickness='1' CornerRadius='12' Padding='12'>
    <StackPanel>
     <CheckBox Name='DeleteDataCheck' Style='{StaticResource ModernCheckBox}' IsChecked='False' Content='Delete all Rhythm Dock data from this Windows account'/>
     <TextBlock Text='Deletes library data and settings. Original music files stay.' Foreground='#C7AEB9' TextWrapping='Wrap' Margin='27,5,0,0' FontSize='13'/>
    </StackPanel>
   </Border>
   <TextBlock Name='UninstallError' Visibility='Collapsed' Foreground='#FDA4AF' TextWrapping='Wrap' Margin='0,12,0,0'/>
  </StackPanel>
 </Viewbox>
 <Border Grid.Row='1' BorderBrush='#263A4E' BorderThickness='0,1,0,0' Padding='0,14,0,0' Margin='0,10,0,0'>
  <StackPanel Orientation='Horizontal' HorizontalAlignment='Right'>
   <Button Name='UninstallCancelBtn' Style='{StaticResource SecondaryButton}' Content='Cancel' Margin='0,0,12,0'/>
   <Button Name='UninstallBtn' Style='{StaticResource PrimaryButton}' Content='Uninstall Rhythm Dock'/>
  </StackPanel>
 </Border>
</Grid>";
    }
}
