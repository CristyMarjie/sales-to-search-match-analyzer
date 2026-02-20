// ============================================================
// .INC Sales-to-Search Match Analyzer — App Logic
// ============================================================

// --- State ---
let searchData = null;   // parsed search terms data
let salesData = null;    // parsed sales data
let searchValid = false;
let salesValid = false;
let reportResults = null; // stored results for export
let chartInstance = null;

// --- DOM refs ---
const searchFileInput = document.getElementById('searchFileInput');
const salesFileInput = document.getElementById('salesFileInput');
const searchDropZone = document.getElementById('searchDropZone');
const salesDropZone = document.getElementById('salesDropZone');
const searchFileStatus = document.getElementById('searchFileStatus');
const salesFileStatus = document.getElementById('salesFileStatus');
const generateBtn = document.getElementById('generateBtn');

// ============================================================
// File Upload Handlers
// ============================================================

// --- Click-to-upload ---
searchFileInput.addEventListener('change', (e) => handleFile(e.target.files[0], 'search'));
salesFileInput.addEventListener('change', (e) => handleFile(e.target.files[0], 'sales'));

// --- Drag & Drop ---
setupDropZone(searchDropZone, 'search');
setupDropZone(salesDropZone, 'sales');

function setupDropZone(zone, type) {
    zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        zone.classList.add('drag-over');
    });
    zone.addEventListener('dragleave', () => {
        zone.classList.remove('drag-over');
    });
    zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('drag-over');
        const file = e.dataTransfer.files[0];
        if (file) handleFile(file, type);
    });
    // Also allow clicking the whole zone
    zone.addEventListener('click', (e) => {
        if (e.target.tagName !== 'BUTTON' && e.target.tagName !== 'INPUT') {
            const input = type === 'search' ? searchFileInput : salesFileInput;
            input.click();
        }
    });
}

// ============================================================
// File Parsing & Validation
// ============================================================

function handleFile(file, type) {
    if (!file) return;

    // Check extension
    if (!file.name.toLowerCase().endsWith('.csv')) {
        showStatus(type, 'error', `"${file.name}" is not a .csv file. Please upload a CSV file.`);
        setValid(type, false);
        return;
    }

    Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
            if (results.errors.length > 0 && results.data.length === 0) {
                showStatus(type, 'error', `Failed to parse "${file.name}": ${results.errors[0].message}`);
                setValid(type, false);
                return;
            }

            if (results.data.length === 0) {
                showStatus(type, 'error', `"${file.name}" contains no data rows.`);
                setValid(type, false);
                return;
            }

            const columns = results.meta.fields || [];

            if (type === 'search') {
                validateSearchFile(file.name, columns, results.data);
            } else {
                validateSalesFile(file.name, columns, results.data);
            }
        },
        error: (err) => {
            showStatus(type, 'error', `Error reading "${file.name}": ${err.message}`);
            setValid(type, false);
        }
    });
}

function validateSearchFile(fileName, columns, data) {
    // Normalize column names for flexible matching
    const colLower = columns.map(c => c.trim().toLowerCase());

    if (!colLower.includes('search_term')) {
        const suggestion = columns.join(', ');
        showStatus('search', 'error',
            `Missing required column "search_term". Found columns: ${suggestion}`);
        setValid('search', false);
        return;
    }

    // Find the actual column key for search_term (preserving original case)
    const searchTermKey = columns.find(c => c.trim().toLowerCase() === 'search_term');

    // Find optional search count column
    const countKey = columns.find(c =>
        c.trim().toLowerCase().includes('uniques') &&
        c.trim().toLowerCase().includes('domain search')
    ) || null;

    // Normalize data
    searchData = data.map(row => ({
        raw_term: (row[searchTermKey] || '').trim(),
        normalized: normalizeTerm((row[searchTermKey] || '').trim()),
        count: countKey ? parseInt(row[countKey], 10) || 0 : 0
    })).filter(r => r.raw_term.length > 0);

    showStatus('search', 'success',
        `✅ "${fileName}" — ${searchData.length.toLocaleString()} search terms loaded.`);
    setValid('search', true);
}

function validateSalesFile(fileName, columns, data) {
    const colLower = columns.map(c => c.trim().toLowerCase());

    const missing = [];
    if (!colLower.includes('domain_name')) missing.push('domain_name');
    if (!colLower.includes('registrar_company')) missing.push('registrar_company');

    if (missing.length > 0) {
        showStatus('sales', 'error',
            `Missing required column(s): ${missing.join(', ')}. Found: ${columns.join(', ')}`);
        setValid('sales', false);
        return;
    }

    // Map actual column keys
    const domainKey = columns.find(c => c.trim().toLowerCase() === 'domain_name');
    const registrarKey = columns.find(c => c.trim().toLowerCase() === 'registrar_company');
    const amountKey = columns.find(c => c.trim().toLowerCase() === 'amount_usd') || null;
    const typeKey = columns.find(c => c.trim().toLowerCase() === 'type') || null;
    const dateKey = columns.find(c => c.trim().toLowerCase() === 'transaction_date') || null;

    salesData = data.map(row => ({
        domain_name: (row[domainKey] || '').trim(),
        registrar_company: (row[registrarKey] || '').trim(),
        amount_usd: amountKey ? parseFloat(row[amountKey]) || 0 : 0,
        type: typeKey ? (row[typeKey] || '').trim() : '',
        transaction_date: dateKey ? (row[dateKey] || '').trim() : ''
    })).filter(r => r.domain_name.length > 0);

    showStatus('sales', 'success',
        `✅ "${fileName}" — ${salesData.length.toLocaleString()} transactions loaded.`);
    setValid('sales', true);
}

// ============================================================
// Helpers
// ============================================================

/**
 * Normalize a term: lowercase, strip .inc suffix, trim whitespace.
 */
function normalizeTerm(term) {
    let t = term.toLowerCase().trim();
    if (t.endsWith('.inc')) {
        t = t.slice(0, -4);
    }
    return t;
}

function showStatus(type, status, message) {
    const el = type === 'search' ? searchFileStatus : salesFileStatus;
    el.textContent = message;
    el.className = 'file-status ' + status;

    const zone = type === 'search' ? searchDropZone : salesDropZone;
    zone.classList.remove('valid', 'invalid');
    zone.classList.add(status === 'success' ? 'valid' : 'invalid');
}

function setValid(type, isValid) {
    if (type === 'search') searchValid = isValid;
    else salesValid = isValid;
    generateBtn.disabled = !(searchValid && salesValid);
}

// ============================================================
// Report Generation (Core Matching Logic)
// ============================================================

function generateReport() {
    if (!searchData || !salesData) return;

    // 1. Build normalized search terms lookup: term -> { raw_term, count }
    const searchMap = new Map();
    for (const s of searchData) {
        const key = s.normalized;
        if (!searchMap.has(key)) {
            searchMap.set(key, { raw_term: s.raw_term, count: s.count });
        } else {
            // Merge: keep highest count, prefer the .inc version for display
            const existing = searchMap.get(key);
            existing.count = Math.max(existing.count, s.count);
            if (s.raw_term.toLowerCase().endsWith('.inc')) {
                existing.raw_term = s.raw_term;
            }
        }
    }

    // 2. Filter out NameSilo sales
    const totalSales = salesData.length;
    const filteredSales = salesData.filter(
        s => !s.registrar_company.toLowerCase().includes('namesilo')
    );
    const excludedCount = totalSales - filteredSales.length;

    // 3. Match each filtered sale against search terms
    const matched = [];
    const unmatched = [];

    for (const sale of filteredSales) {
        const normalizedDomain = normalizeTerm(sale.domain_name);
        const searchHit = searchMap.get(normalizedDomain);

        if (searchHit) {
            matched.push({
                ...sale,
                matched_search_term: searchHit.raw_term,
                search_count: searchHit.count
            });
        } else {
            unmatched.push(sale);
        }
    }

    // 4. Calculate percentage
    const percentMatch = filteredSales.length > 0
        ? ((matched.length / filteredSales.length) * 100).toFixed(2)
        : 0;

    // Store results for export
    reportResults = { matched, unmatched, filteredSales, totalSales, excludedCount, percentMatch };

    // 5. Render
    renderStats(totalSales, excludedCount, filteredSales.length, searchMap.size, matched.length, percentMatch);
    renderChart(matched.length, unmatched.length);
    renderMatchedTable(matched);
    renderUnmatchedTable(unmatched);

    // Show dashboard
    document.getElementById('resultsDashboard').classList.remove('hidden');
    document.getElementById('resultsDashboard').scrollIntoView({ behavior: 'smooth' });
}

// ============================================================
// Rendering
// ============================================================

function renderStats(total, excluded, filtered, searchTerms, matched, percent) {
    document.getElementById('statTotalSales').textContent = total.toLocaleString();
    document.getElementById('statExcluded').textContent = excluded.toLocaleString();
    document.getElementById('statFiltered').textContent = filtered.toLocaleString();
    document.getElementById('statSearchTerms').textContent = searchTerms.toLocaleString();
    document.getElementById('statMatched').textContent = matched.toLocaleString();
    document.getElementById('statPercent').textContent = percent + '%';
}

function renderChart(matchedCount, unmatchedCount) {
    const ctx = document.getElementById('matchChart').getContext('2d');

    if (chartInstance) {
        chartInstance.destroy();
    }

    chartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: ['Matched (Searched & Sold)', 'Unmatched (Sold, Not Searched)'],
            datasets: [{
                data: [matchedCount, unmatchedCount],
                backgroundColor: ['#27ae60', '#e74c3c'],
                borderWidth: 2,
                borderColor: '#fff'
            }]
        },
        options: {
            responsive: true,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { font: { size: 12 } }
                },
                tooltip: {
                    callbacks: {
                        label: (ctx) => {
                            const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                            const pct = ((ctx.parsed / total) * 100).toFixed(1);
                            return ` ${ctx.label}: ${ctx.parsed.toLocaleString()} (${pct}%)`;
                        }
                    }
                }
            }
        }
    });
}

function renderMatchedTable(matched) {
    const tbody = document.querySelector('#matchedTable tbody');
    tbody.innerHTML = '';
    document.getElementById('matchedCount').textContent = matched.length.toLocaleString();

    matched.forEach((row, i) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${i + 1}</td>
            <td>${esc(row.domain_name)}</td>
            <td>${esc(row.matched_search_term)}</td>
            <td>${row.search_count.toLocaleString()}</td>
            <td>${formatUSD(row.amount_usd)}</td>
            <td>${esc(row.registrar_company)}</td>
            <td>${esc(row.transaction_date)}</td>
        `;
        tbody.appendChild(tr);
    });
}

function renderUnmatchedTable(unmatched) {
    const tbody = document.querySelector('#unmatchedTable tbody');
    tbody.innerHTML = '';
    document.getElementById('unmatchedCount').textContent = unmatched.length.toLocaleString();

    unmatched.forEach((row, i) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${i + 1}</td>
            <td>${esc(row.domain_name)}</td>
            <td>${formatUSD(row.amount_usd)}</td>
            <td>${esc(row.registrar_company)}</td>
            <td>${esc(row.transaction_date)}</td>
        `;
        tbody.appendChild(tr);
    });
}

function esc(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
}

function formatUSD(amount) {
    if (amount === 0 || amount === undefined) return '$0.00';
    return '$' + amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ============================================================
// Tabs
// ============================================================

function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));

    if (tab === 'matched') {
        document.querySelector('.tab-btn:nth-child(1)').classList.add('active');
        document.getElementById('matchedTab').classList.add('active');
    } else {
        document.querySelector('.tab-btn:nth-child(2)').classList.add('active');
        document.getElementById('unmatchedTab').classList.add('active');
    }
}

// ============================================================
// CSV Export
// ============================================================

function exportCSV(type) {
    if (!reportResults) return;

    let csvContent = '';
    let filename = '';

    if (type === 'matched') {
        csvContent = 'Domain Name,Search Term,Search Count,Sale Amount (USD),Registrar,Transaction Date\n';
        reportResults.matched.forEach(row => {
            csvContent += `"${csvEsc(row.domain_name)}","${csvEsc(row.matched_search_term)}",${row.search_count},"${row.amount_usd}","${csvEsc(row.registrar_company)}","${csvEsc(row.transaction_date)}"\n`;
        });
        filename = 'matched_domains.csv';
    } else if (type === 'unmatched') {
        csvContent = 'Domain Name,Sale Amount (USD),Registrar,Transaction Date\n';
        reportResults.unmatched.forEach(row => {
            csvContent += `"${csvEsc(row.domain_name)}","${row.amount_usd}","${csvEsc(row.registrar_company)}","${csvEsc(row.transaction_date)}"\n`;
        });
        filename = 'unmatched_sales.csv';
    } else {
        // Full report
        csvContent = 'Domain Name,Match Status,Search Term,Search Count,Sale Amount (USD),Registrar,Transaction Date\n';
        reportResults.matched.forEach(row => {
            csvContent += `"${csvEsc(row.domain_name)}","Matched","${csvEsc(row.matched_search_term)}",${row.search_count},"${row.amount_usd}","${csvEsc(row.registrar_company)}","${csvEsc(row.transaction_date)}"\n`;
        });
        reportResults.unmatched.forEach(row => {
            csvContent += `"${csvEsc(row.domain_name)}","Unmatched","","","${row.amount_usd}","${csvEsc(row.registrar_company)}","${csvEsc(row.transaction_date)}"\n`;
        });

        // Add summary rows
        csvContent += '\n';
        csvContent += `"SUMMARY"\n`;
        csvContent += `"Total Sales (Raw)","${reportResults.totalSales}"\n`;
        csvContent += `"NameSilo Excluded","${reportResults.excludedCount}"\n`;
        csvContent += `"Filtered Sales","${reportResults.filteredSales.length}"\n`;
        csvContent += `"Matched Sales","${reportResults.matched.length}"\n`;
        csvContent += `"Unmatched Sales","${reportResults.unmatched.length}"\n`;
        csvContent += `"% Match","${reportResults.percentMatch}%"\n`;
        filename = 'full_match_report.csv';
    }

    downloadCSV(csvContent, filename);
}

function csvEsc(str) {
    return (str || '').replace(/"/g, '""');
}

function downloadCSV(content, filename) {
    const blob = new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// ============================================================
// HTML Report Export
// ============================================================

function exportHTML() {
    if (!reportResults) return;

    const r = reportResults;
    const chartDataURL = document.getElementById('matchChart').toDataURL('image/png');
    const generatedDate = new Date().toLocaleString();

    // Build matched rows
    let matchedRows = '';
    r.matched.forEach((row, i) => {
        matchedRows += `<tr>
            <td>${i + 1}</td>
            <td>${h(row.domain_name)}</td>
            <td>${h(row.matched_search_term)}</td>
            <td>${row.search_count.toLocaleString()}</td>
            <td>${formatUSD(row.amount_usd)}</td>
            <td>${h(row.registrar_company)}</td>
            <td>${h(row.transaction_date)}</td>
        </tr>`;
    });

    // Build unmatched rows
    let unmatchedRows = '';
    r.unmatched.forEach((row, i) => {
        unmatchedRows += `<tr>
            <td>${i + 1}</td>
            <td>${h(row.domain_name)}</td>
            <td>${formatUSD(row.amount_usd)}</td>
            <td>${h(row.registrar_company)}</td>
            <td>${h(row.transaction_date)}</td>
        </tr>`;
    });

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>.INC Sales-to-Search Match Report — ${generatedDate}</title>
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f0f2f5;color:#1a1a2e;line-height:1.6}
header{background:linear-gradient(135deg,#1a1a2e,#16213e);color:#fff;padding:2rem;text-align:center}
header h1{font-size:1.6rem;margin-bottom:0.3rem}
header p{font-size:0.9rem;opacity:0.85}
main{max-width:1100px;margin:0 auto;padding:1.5rem 1rem 3rem}
.report-meta{background:#fff;border-radius:12px;padding:1rem 1.5rem;margin-bottom:1.5rem;box-shadow:0 2px 8px rgba(0,0,0,0.06);font-size:0.85rem;color:#666}
.stats-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:0.8rem;margin-bottom:1.5rem}
.stat-card{background:#fff;border:1px solid #e2e6ea;border-radius:10px;padding:1rem;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,0.06)}
.stat-label{font-size:0.8rem;color:#666;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:0.3rem}
.stat-value{font-size:1.6rem;font-weight:700;color:#1a1a2e}
.stat-big{font-size:2.2rem}
.stat-excluded .stat-value{color:#c0392b}
.stat-matched .stat-value{color:#27ae60}
.stat-highlight{border-color:#0f3460;background:linear-gradient(135deg,#0f3460,#16213e)}
.stat-highlight .stat-label{color:rgba(255,255,255,0.8)}
.stat-highlight .stat-value{color:#fff}
.chart-container{text-align:center;margin-bottom:1.5rem}
.chart-container img{max-width:400px;width:100%}
section.table-section{background:#fff;border-radius:12px;padding:1.5rem;margin-bottom:1.5rem;box-shadow:0 2px 8px rgba(0,0,0,0.06)}
section.table-section h2{font-size:1.1rem;margin-bottom:0.8rem}
.table-wrapper{overflow-x:auto;border:1px solid #e2e6ea;border-radius:8px}
table{width:100%;border-collapse:collapse;font-size:0.82rem}
th{background:#f0f2f5;padding:0.5rem 0.7rem;text-align:left;font-weight:600;color:#444;border-bottom:2px solid #e2e6ea;white-space:nowrap}
td{padding:0.4rem 0.7rem;border-bottom:1px solid #f0f2f5}
tr:hover{background:#f8f9fb}
footer{text-align:center;padding:1.5rem;font-size:0.8rem;color:#999}
@media(max-width:768px){.stats-grid{grid-template-columns:repeat(2,1fr)}.stat-highlight{grid-column:span 2}}
@media(max-width:480px){.stats-grid{grid-template-columns:1fr}.stat-highlight{grid-column:span 1}}
</style>
</head>
<body>
<header>
<h1>.INC Sales-to-Search Match Report</h1>
<p>Auto-generated shareable report</p>
</header>
<main>
<div class="report-meta">
<strong>Generated:</strong> ${generatedDate} &nbsp;|&nbsp;
<strong>Total Sales (Raw):</strong> ${r.totalSales.toLocaleString()} &nbsp;|&nbsp;
<strong>NameSilo Excluded:</strong> ${r.excludedCount.toLocaleString()} &nbsp;|&nbsp;
<strong>Filtered Sales:</strong> ${r.filteredSales.length.toLocaleString()}
</div>
<div class="stats-grid">
<div class="stat-card"><div class="stat-label">Total Sales (Raw)</div><div class="stat-value">${r.totalSales.toLocaleString()}</div></div>
<div class="stat-card stat-excluded"><div class="stat-label">NameSilo Excluded</div><div class="stat-value">${r.excludedCount.toLocaleString()}</div></div>
<div class="stat-card"><div class="stat-label">Filtered Sales</div><div class="stat-value">${r.filteredSales.length.toLocaleString()}</div></div>
<div class="stat-card stat-matched"><div class="stat-label">Matched Sales</div><div class="stat-value">${r.matched.length.toLocaleString()}</div></div>
<div class="stat-card"><div class="stat-label">Unmatched Sales</div><div class="stat-value">${r.unmatched.length.toLocaleString()}</div></div>
<div class="stat-card stat-highlight"><div class="stat-label">% Match</div><div class="stat-value stat-big">${r.percentMatch}%</div></div>
</div>
<div class="chart-container"><img src="${chartDataURL}" alt="Match Chart"></div>
<section class="table-section">
<h2>✅ Matched Domains (${r.matched.length.toLocaleString()})</h2>
<div class="table-wrapper"><table>
<thead><tr><th>#</th><th>Domain Name</th><th>Search Term</th><th>Search Count</th><th>Sale Amount (USD)</th><th>Registrar</th><th>Transaction Date</th></tr></thead>
<tbody>${matchedRows}</tbody>
</table></div>
</section>
<section class="table-section">
<h2>❌ Unmatched Sales (${r.unmatched.length.toLocaleString()})</h2>
<div class="table-wrapper"><table>
<thead><tr><th>#</th><th>Domain Name</th><th>Sale Amount (USD)</th><th>Registrar</th><th>Transaction Date</th></tr></thead>
<tbody>${unmatchedRows}</tbody>
</table></div>
</section>
</main>
<footer><p>&copy; 2026 .INC Sales-to-Search Match Analyzer — Shareable Report</p></footer>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `INC_Match_Report_${new Date().toISOString().slice(0, 10)}.html`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

/** HTML-escape helper for the exported report */
function h(str) {
    return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ============================================================
// Shareable Link (URL hash encoding)
// ============================================================

/**
 * Compresses report data into a URL hash so the link can be shared.
 * The recipient opens the link and sees the report without needing the CSVs.
 */
/**
 * Opens the full report (all data) in a new browser tab via the long compressed URL.
 */
function openFullReportLink() {
    if (!reportResults) return;

    const statusEl = document.getElementById('shareLinkStatus');
    statusEl.textContent = 'Generating full report link...';
    statusEl.style.color = '#666';

    try {
        const payload = buildSharePayload(reportResults);
        const json = JSON.stringify(payload);
        const compressed = deflateToBase64(json);
        const shareUrl = window.location.origin + window.location.pathname + '#report=' + compressed;

        window.open(shareUrl, '_blank');

        statusEl.innerHTML = '✅ Full report opened in a new tab.<br><small style="color:#888">URL is ' +
            shareUrl.length.toLocaleString() + ' chars — too long for Slack, use the Slack button instead.</small>';
        statusEl.style.color = '#27ae60';
    } catch (e) {
        statusEl.textContent = '⚠️ Failed to generate link: ' + e.message;
        statusEl.style.color = '#e74c3c';
    }
}

/**
 * Generates a short, Slack-friendly summary link (stats + top 10 matched) and copies it.
 */
function copySlackLink() {
    if (!reportResults) return;

    const statusEl = document.getElementById('shareLinkStatus');
    statusEl.textContent = 'Generating Slack-friendly link...';
    statusEl.style.color = '#666';

    const SLACK_SAFE_LIMIT = 4000;

    try {
        const summaryPayload = buildSummaryPayload(reportResults);
        const summaryJson = JSON.stringify(summaryPayload);
        const summaryCompressed = deflateToBase64(summaryJson);
        const shareUrl = window.location.origin + window.location.pathname + '#report=' + summaryCompressed;

        if (shareUrl.length > SLACK_SAFE_LIMIT) {
            statusEl.textContent = '⚠️ Even the summary is too large. Use the HTML export and upload it to Slack.';
            statusEl.style.color = '#e74c3c';
            return;
        }

        copyToClipboard(shareUrl, statusEl,
            '✅ Slack-friendly link copied! (' + shareUrl.length.toLocaleString() + ' chars)<br>' +
            '<small style="color:#888">Contains stats + top 10 matched domains. Use "Open Full Report Link" for all data.</small>');
    } catch (e) {
        statusEl.textContent = '⚠️ Failed to generate link: ' + e.message;
        statusEl.style.color = '#e74c3c';
    }
}

function copyToClipboard(text, statusEl, successHtml) {
    navigator.clipboard.writeText(text).then(() => {
        statusEl.innerHTML = successHtml;
        statusEl.style.color = '#27ae60';
    }).catch(() => {
        statusEl.innerHTML = '📋 Copy this link:<br><input type="text" value="' +
            text.replace(/"/g, '&quot;') +
            '" style="width:100%;padding:4px;font-size:0.8rem;margin-top:4px" onclick="this.select()" readonly>';
        statusEl.style.color = '#0f3460';
    });
}

/** Build a compact payload from report results */
function buildSharePayload(r) {
    return {
        v: 1, // version for future compat
        ts: r.totalSales,
        ex: r.excludedCount,
        fs: r.filteredSales.length,
        pct: r.percentMatch,
        m: r.matched.map(row => ([
            row.domain_name,
            row.matched_search_term,
            row.search_count,
            row.amount_usd,
            row.registrar_company,
            row.transaction_date
        ])),
        u: r.unmatched.map(row => ([
            row.domain_name,
            row.amount_usd,
            row.registrar_company,
            row.transaction_date
        ]))
    };
}

/** Build a summary-only payload (no per-row data) for short URLs */
function buildSummaryPayload(r) {
    // Include top 10 matched domains as a preview
    const topMatched = r.matched.slice(0, 10).map(row => ([
        row.domain_name,
        row.matched_search_term,
        row.search_count,
        row.amount_usd,
        row.registrar_company,
        row.transaction_date
    ]));
    return {
        v: 1,
        summary: true,
        ts: r.totalSales,
        ex: r.excludedCount,
        fs: r.filteredSales.length,
        pct: r.percentMatch,
        mc: r.matched.length,
        uc: r.unmatched.length,
        m: topMatched,
        u: []
    };
}

/** Compress string to URL-safe base64 using pako deflate */
function deflateToBase64(str) {
    const bytes = pako.deflate(new TextEncoder().encode(str));
    // Convert Uint8Array to base64 via binary string
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decompress URL-safe base64 back to string using pako inflate */
function inflateFromBase64(b64) {
    // Restore standard base64
    let std = b64.replace(/-/g, '+').replace(/_/g, '/');
    while (std.length % 4) std += '=';
    const binary = atob(std);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(pako.inflate(bytes));
}

// ============================================================
// Auto-load report from URL hash on page load
// ============================================================

function checkForSharedReport() {
    const hash = window.location.hash;
    if (!hash.startsWith('#report=')) return;

    try {
        const b64 = hash.substring('#report='.length);
        const json = inflateFromBase64(b64);
        const payload = JSON.parse(json);

        if (!payload || payload.v !== 1) return;

        // Reconstruct reportResults from payload
        const matched = payload.m.map(r => ({
            domain_name: r[0],
            matched_search_term: r[1],
            search_count: r[2],
            amount_usd: r[3],
            registrar_company: r[4],
            transaction_date: r[5]
        }));

        const unmatched = payload.u.map(r => ({
            domain_name: r[0],
            amount_usd: r[1],
            registrar_company: r[2],
            transaction_date: r[3]
        }));

        const isSummary = payload.summary === true;
        const totalMatched = isSummary ? payload.mc : matched.length;
        const totalUnmatched = isSummary ? payload.uc : unmatched.length;

        reportResults = {
            matched,
            unmatched,
            filteredSales: isSummary ? [] : matched.concat(unmatched),
            totalSales: payload.ts,
            excludedCount: payload.ex,
            percentMatch: payload.pct
        };

        // Render the dashboard
        renderStats(payload.ts, payload.ex, payload.fs, '—', totalMatched, payload.pct);
        renderMatchedTable(matched);
        renderUnmatchedTable(unmatched);

        // Show dashboard, hide upload section
        document.getElementById('resultsDashboard').classList.remove('hidden');
        document.querySelector('.upload-section').style.display = 'none';
        document.querySelector('.instructions-panel').style.display = 'none';

        // Render chart after a brief delay to ensure canvas is visible
        setTimeout(() => {
            renderChart(totalMatched, totalUnmatched);
        }, 100);

        // Add a banner indicating this is a shared report
        const banner = document.createElement('div');
        banner.style.cssText = 'background:#eaf0fb;border:1px solid #b8c9e8;border-radius:8px;padding:0.8rem 1.2rem;margin-bottom:1rem;font-size:0.9rem;color:#0f3460;text-align:center';
        const bannerText = isSummary
            ? '🔗 <strong>Shared Summary Report</strong> — Showing stats and top ' + matched.length + ' matched domains (out of ' + totalMatched.toLocaleString() + ' total). <a href="' + window.location.pathname + '" style="color:#e94560">Generate a full report →</a>'
            : '🔗 <strong>Shared Report</strong> — This report was shared via link. <a href="' + window.location.pathname + '" style="color:#e94560">Generate a new report →</a>';
        banner.innerHTML = bannerText;
        document.getElementById('resultsDashboard').prepend(banner);

    } catch (e) {
        console.error('Failed to load shared report:', e);
    }
}

// Run on page load
checkForSharedReport();
