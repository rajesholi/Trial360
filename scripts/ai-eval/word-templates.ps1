# AI accuracy study (docs/validation/ai-accuracy-protocol.md §3.2, source 2): public NIH templates converted to PDF.
# Logs are completed with fictitious, rule-based entries chosen from each column's heading (no AI model is used);
# other templates are converted as published and tagged "template" in the manifest.
# Usage: powershell -File scripts/ai-eval/word-templates.ps1 -Corpus ..\tmf360-ai-corpus
param([string]$Corpus = "..\tmf360-ai-corpus")
$ErrorActionPreference = "Stop"
$src = Join-Path (Resolve-Path $Corpus) "templates-src"
$out = Join-Path (Resolve-Path $Corpus) "templates"
New-Item -ItemType Directory -Force $out | Out-Null

$fill = @("nidcr-delegation-log", "nidcr-screening-enrollment-log", "nidcr-training-log", "nidcr-monitoring-visit-log", "nidcr-pd-tracking-log",
          "nccih-delegation-log", "nccih-screening-enrollment-log", "nccih-training-log", "nccih-monitoring-visit-log", "nccih-pd-tracking-log",
          "nccih-ip-accountability-stock", "nccih-ip-accountability-subject")
$names = @("Maria Lopez", "James Chen", "Aisha Patel", "Tomasz Nowak", "Grace Okafor", "Lena Fischer")
$roles = @("Principal Investigator", "Sub-Investigator", "Study Coordinator", "Research Nurse", "Pharmacist", "Data Manager")
$tasks = @("Informed consent", "Eligibility assessment", "AE assessment", "IP dispensing", "CRF completion", "Specimen handling")

function Value([string]$h, [int]$r, [int]$seed) {
  $i = ($r + $seed) % 6
  $d = (Get-Date "2026-03-02").AddDays(7 * $r + $seed).ToString("dd-MMM-yyyy")
  $h = $h.ToLower()
  if ($h -match "date|dd|mmm|yyyy") { return $d }
  if ($h -match "initial") { return (($names[$i] -split " ") | ForEach-Object { $_[0] }) -join "" }
  if ($h -match "signature") { return "/s/ " + $names[$i] }
  if ($h -match "name|staff|person|monitor|trainee") { return $names[$i] }
  if ($h -match "role|title|position") { return $roles[$i] }
  if ($h -match "task|responsib|duties|delegat") { return $tasks[$i] }
  if ($h -match "subject|participant|ptid|id|number|no\.") { return "1-" + (100 + $r + $seed).ToString("000") }
  if ($h -match "lot|batch") { return "LOT-24" + (31 + $r) }
  if ($h -match "quantity|qty|amount|balance|dispensed|returned|received") { return [string](30 - 2 * $r) }
  if ($h -match "visit|purpose|type") { return @("Interim monitoring", "Routine", "Screening", "Week 4")[$r % 4] }
  if ($h -match "training|topic|course") { return @("Protocol v2.0 training", "GCP refresher", "IP handling", "eCRF training")[$r % 4] }
  if ($h -match "deviation|description|comment|reason|outcome|action") { return @("Visit outside window", "Missed lab draw", "Resolved", "Re-consented")[$r % 4] }
  if ($h -match "yes|no|y/n|eligible|enrolled|consent") { return @("Yes", "No")[$r % 2] }
  return "Done"
}

$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.AutomationSecurity = 3   # msoAutomationSecurityForceDisable: no macros
$word.DisplayAlerts = 0
try {
  foreach ($f in Get-ChildItem $src -Filter *.docx) {
    $base = [IO.Path]::GetFileNameWithoutExtension($f.Name)
    $pdf = Join-Path $out ($base + ".pdf")
    if (Test-Path $pdf) { continue }
    try {
    $doc = $word.Documents.Open($f.FullName, $false, $true, $false)   # read-only: the source template is never changed
    if ($fill -contains $base) {
      foreach ($t in $doc.Tables) {
        $rows = $t.Rows.Count; $cols = $t.Columns.Count
        if ($rows -lt 2) { continue }
        $headers = @{}
        for ($c = 1; $c -le $cols; $c++) { try { $headers[$c] = $t.Cell(1, $c).Range.Text -replace "[\r\a\n]", " " } catch { $headers[$c] = "" } }
        $filled = 0
        for ($r = 2; $r -le $rows -and $filled -lt 5; $r++) {
          $any = $false
          for ($c = 1; $c -le $cols; $c++) {
            try { $cell = $t.Cell($r, $c) } catch { continue }
            if (($cell.Range.Text -replace "[\r\a\n\s]", "") -eq "") { $cell.Range.Text = Value $headers[$c] $r ($base.Length % 5); $any = $true }
          }
          if ($any) { $filled++ }
        }
      }
    }
    $doc.ExportAsFixedFormat([string]$pdf, 17)   # wdExportFormatPDF
    Write-Output "$base.pdf"
    } catch { Write-Output "FAILED $base : $($_.Exception.Message)" }
    finally { if ($doc) { try { $doc.Close(0) } catch {} ; $doc = $null } }
  }
} finally { $word.Quit() }
Copy-Item (Join-Path $src "*.pdf") $out
