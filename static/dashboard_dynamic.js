/* ============================================================
   Tamil Nadu GST Analysis Dashboard — Dynamic Neo4j ECharts
   ============================================================ */

document.addEventListener('DOMContentLoaded', function () {

  // 1. Theme Toggle Logic
  const themeToggle = document.getElementById('themeToggle');
  const themeIcon = document.getElementById('themeIcon');
  const htmlTag = document.documentElement;

  function updateThemeIcon(theme) {
    if (theme === 'dark') {
      themeIcon.className = 'fas fa-sun';
      themeIcon.style.color = '#facc15';
    } else {
      themeIcon.className = 'fas fa-moon';
      themeIcon.style.color = '#6366f1';
    }
  }

  themeToggle.addEventListener('click', () => {
    const currentTheme = htmlTag.getAttribute('data-bs-theme');
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    htmlTag.setAttribute('data-bs-theme', newTheme);
    updateThemeIcon(newTheme);
    setTimeout(() => { resizeAllCharts(); }, 300); // Trigger resize after CSS repaints
  });

  // Init Theme
  updateThemeIcon(htmlTag.getAttribute('data-bs-theme') || 'dark');


  // If no neoData or it's empty, stop here
  if (typeof neoData === 'undefined' || !neoData || !neoData.relations_by_fy || neoData.relations_by_fy.length === 0) {
    console.warn("No Neo4j Data available to render charts.");
    return;
  }

  // 2. Global State & Data Prep
  let availableFYs = neoData.relations_by_fy.map(d => d.fy).sort((a, b) => b - a);
  let currentFY = availableFYs[0]; // Default to most recent FY

  const fySelector = document.getElementById('fySelector');
  if (fySelector) {
    availableFYs.forEach(fy => {
      let opt = document.createElement('option');
      opt.value = opt.textContent = fy;
      fySelector.appendChild(opt);
    });

    // On FY change -> Re-render
    fySelector.addEventListener('change', function (e) {
      currentFY = parseInt(e.target.value);
      renderDashboard(currentFY);
    });
  }

  // Chart instances
  let c0, c1, c15, c2, c25, c3, c35, c4, c45;

  // Initialize ECharts instances
  function initCharts() {
    c0 = echarts.init(document.getElementById('chart0_allFyLine'));
    c1 = echarts.init(document.getElementById('chart1_hsnPie'));
    c15 = echarts.init(document.getElementById('chart15_taxPie'));
    c2 = echarts.init(document.getElementById('chart2_monthlyLine'));
    c25 = echarts.init(document.getElementById('chart25_hsnStacked'));
    c3 = echarts.init(document.getElementById('chart3_sankey_basic'));
    c35 = echarts.init(document.getElementById('chart35_sankey_river'));
    c4 = echarts.init(document.getElementById('chart4_fyCompare'));
    c45 = echarts.init(document.getElementById('chart45_topHsn'));

    window.addEventListener('resize', resizeAllCharts);
  }

  function resizeAllCharts() {
    [c0, c1, c15, c2, c25, c3, c35, c4, c45].forEach(c => { if (c) c.resize(); });
  }

  // --- Theme helpers for ECharts ---
  function isDark() { return document.documentElement.getAttribute('data-bs-theme') !== 'light'; }
  function getTextColor() { return isDark() ? '#e2e8f0' : '#334155'; }
  function getMutedColor() { return isDark() ? '#64748b' : '#64748b'; }
  function getSplitLine() { return isDark() ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'; }
  function getBg() { return 'transparent'; }

  const PALS = [
    '#6366f1', '#06b6d4', '#10b981', '#f59e0b',
    '#f43f5e', '#8b5cf6', '#ec4899', '#14b8a6',
    '#84cc16', '#f97316', '#3b82f6', '#a855f7',
    '#22c55e', '#ef4444'
  ];

  /* ========================================================
     DATA PARSING AGGREGATORS
     ======================================================== */

  // Safely extract HSN Data for a specific FY
  function getHsnData(fy) {
    let fyBlock = neoData.hsn_by_fy.find(x => x.fy === fy);
    return fyBlock ? fyBlock.monthly_hsn : [];
  }

  // Safely extract Relations (Invoice) Data for a specific FY
  function getRelationsData(fy) {
    let fyBlock = neoData.relations_by_fy.find(x => x.fy === fy);
    return fyBlock ? fyBlock.neighbors : [];
  }

  const MONTH_MAP = {
    4: "Apr", 5: "May", 6: "Jun", 7: "Jul", 8: "Aug", 9: "Sep",
    10: "Oct", 11: "Nov", 12: "Dec", 1: "Jan", 2: "Feb", 3: "Mar"
  };

  // Convert raw fp (e.g., 42022) to Month Label "Apr 2022"
  function parseFp(fp) {
    let fpStr = String(fp);
    if (fpStr.length < 5) return fpStr;
    let m = fpStr.length === 5 ? parseInt(fpStr.substring(0, 1)) : parseInt(fpStr.substring(0, 2));
    let y = fpStr.length === 5 ? fpStr.substring(1) : fpStr.substring(2);
    return (MONTH_MAP[m] || m) + " '" + y.substring(2);
  }

  // Convert raw fp to sortable key (YYYYMM)
  function sortKeyFp(fp) {
    let fpStr = String(fp);
    if (fpStr.length < 5) return 0;
    let m = fpStr.length === 5 ? parseInt(fpStr.substring(0, 1)) : parseInt(fpStr.substring(0, 2));
    let y = fpStr.length === 5 ? parseInt(fpStr.substring(1)) : parseInt(fpStr.substring(2));
    return y * 100 + m;
  }

  function fmtR(num) {
    if (!num) return '0';
    if (num >= 10000000) return (num / 10000000).toFixed(2) + 'Cr';
    if (num >= 100000) return (num / 100000).toFixed(2) + 'L';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'k';
    return num.toFixed(0);
  }

  /* ========================================================
     RENDER LOGIC
     ======================================================== */

  function renderDashboard(fy) {

    let hsnMonths = getHsnData(fy);
    let relationsNodes = getRelationsData(fy);

    // --- SECTION 2: HIGHLIGHTS ---
    let thisFyTurnover = 0;
    let thisFyTax = 0;
    let totalTurnoverAllYrs = 0;
    let invoiceCountAllYrs = 0;

    // Calc "This FY Turnover" based on Taxable Value in relations
    relationsNodes.forEach(n => {
      n.relations.forEach(r => {
        thisFyTurnover += (r['Taxable Value'] || 0);
      });
    });

    // Calc "Total Tax Paid This FY" based on HSN values array [cess, taxval, cgst, igst, sgst]
    hsnMonths.forEach(m => {
      m.hsn_data.forEach(h => {
        thisFyTax += (h.values[0] + h.values[2] + h.values[3] + h.values[4]);
      });
    });

    // Calc Averages across ALL years
    neoData.relations_by_fy.forEach(yr => {
      yr.neighbors.forEach(n => {
        n.relations.forEach(r => {
          totalTurnoverAllYrs += (r['Taxable Value'] || 0);
          invoiceCountAllYrs += (r['Invoice Count'] || 0);
        });
      });
    });

    let avgTrn = neoData.relations_by_fy.length > 0 ? (totalTurnoverAllYrs / neoData.relations_by_fy.length) : 0;
    let avgInv = invoiceCountAllYrs > 0 ? (totalTurnoverAllYrs / invoiceCountAllYrs) : 0;

    document.getElementById('valThisFyTurnover').innerText = '₹' + fmtR(thisFyTurnover);
    document.getElementById('valAvgTurnover').innerText = '₹' + fmtR(avgTrn);
    document.getElementById('valAvgInvoice').innerText = '₹' + fmtR(avgInv);
    document.getElementById('valTotalTax').innerText = '₹' + fmtR(thisFyTax);


    // --- SECTION 3: GRAPHS ---

    // CHART 0: All FY Turnover Line
    let mainStateCode = (neoData.gstin || '').substring(0, 2);
    let fyTurnoverData = neoData.relations_by_fy.map(yrBlock => {
      let fyt = 0, intra = 0, inter = 0;
      yrBlock.neighbors.forEach(n => {
        let isIntra = (n.neighbor_gstin && n.neighbor_gstin.substring(0, 2) === mainStateCode);
        n.relations.forEach(r => { 
          let val = r['Taxable Value'] || 0;
          fyt += val; 
          if (isIntra) intra += val; else inter += val;
        });
      });
      return { fy: yrBlock.fy, t: fyt, intra: intra, inter: inter };
    });
    // Sort by FY ascending
    fyTurnoverData.sort((a,b) => a.fy - b.fy);

    c0.setOption({
      backgroundColor: getBg(), 
      tooltip: { trigger: 'axis', valueFormatter: v => '₹' + fmtR(v) },
      legend: { textStyle: { color: getTextColor() } },
      grid: { left: 65, right: 30, top: 40, bottom: 40 },
      xAxis: { type: 'category', data: fyTurnoverData.map(d => 'FY ' + d.fy), axisLabel: { color: getTextColor() } },
      yAxis: { type: 'value', axisLabel: { formatter: v => fmtR(v), color: getTextColor() }, splitLine: { lineStyle: { color: getSplitLine() } } },
      series: [
        { 
          name: 'Total', type: 'line', smooth: true, 
          data: fyTurnoverData.map(d => d.t), 
          lineStyle: { width: 3, color: '#6366f1' }, 
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(99,102,241,0.5)' },
              { offset: 1, color: 'rgba(99,102,241,0.0)' }
            ])
          },
          symbolSize: 8 
        },
        {
          name: 'Intra-State', type: 'line', smooth: true, 
          data: fyTurnoverData.map(d => d.intra), 
          lineStyle: { width: 3, color: '#10b981', type: 'dashed' }, 
          symbolSize: 6 
        },
        {
          name: 'Inter-State', type: 'line', smooth: true, 
          data: fyTurnoverData.map(d => d.inter), 
          lineStyle: { width: 3, color: '#f59e0b', type: 'dotted' }, 
          symbolSize: 6 
        }
      ]
    });

    // CHART 1: HSN distribution of this year pi chart (Based on taxval h.values[1])
    let hsnDist = {};
    let totalHsnVal = 0;
    hsnMonths.forEach(m => {
      m.hsn_data.forEach(h => {
        let val = h.values[1] || 0;
        hsnDist[h.hsn_code] = (hsnDist[h.hsn_code] || 0) + val;
        totalHsnVal += val;
      });
    });

    let chart1Data = [];
    let otherVal = 0;

    // Group < 2% into 'Other'
    let topHsnCodes = new Set();
    Object.keys(hsnDist).forEach(k => {
      if (hsnDist[k] / totalHsnVal >= 0.02) {
        chart1Data.push({ name: 'HSN ' + k, value: hsnDist[k] });
        topHsnCodes.add(k);
      } else {
        otherVal += hsnDist[k];
      }
    });

    if (otherVal > 0) {
      chart1Data.push({ name: 'Other', value: otherVal });
    }

    c1.setOption({
      backgroundColor: getBg(),
      color: PALS,
      tooltip: { trigger: 'item', formatter: p => p.name + ':<br/>₹' + fmtR(p.value) + ' (' + p.percent + '%)' },
      series: [{
        type: 'pie', radius: ['20%', '70%'], center: ['50%', '50%'],
        roseType: 'area', itemStyle: { borderRadius: 8 },
        label: { show: true, formatter: '{b}\n({d}%)', color: getTextColor() },
        data: chart1Data
      }]
    });


    // CHART 1.5: Total Tax paid this Fy SGST IGST CGST CESS pi chart
    let t_cess = 0, t_cgst = 0, t_igst = 0, t_sgst = 0;
    hsnMonths.forEach(m => {
      m.hsn_data.forEach(h => {
        t_cess += h.values[0]; t_cgst += h.values[2];
        t_igst += h.values[3]; t_sgst += h.values[4];
      });
    });

    c15.setOption({
      backgroundColor: getBg(), color: ['#6366f1', '#10b981', '#f59e0b', '#f43f5e'],
      tooltip: { trigger: 'item', formatter: p => p.name + ':<br/>₹' + fmtR(p.value) + ' (' + p.percent + '%)' },
      legend: { bottom: 0, textStyle: { color: getTextColor() } },
      series: [{
        type: 'pie', radius: ['40%', '70%'],
        itemStyle: { borderRadius: 5, borderColor: isDark() ? '#1a1d2e' : '#fff', borderWidth: 2 },
        label: { show: false },
        data: [
          { value: t_cgst, name: 'CGST' }, { value: t_sgst, name: 'SGST' },
          { value: t_igst, name: 'IGST' }, { value: t_cess, name: 'CESS' }
        ]
      }]
    });


    // CHART 2 & 2.5: aggregate monthly arrays First
    // Map relations_by_fy `fp` for Chart 2 (monthly turnover line)
    let moTurnoverNodes = {};
    relationsNodes.forEach(n => {
      n.relations.forEach(r => {
        let pMonth = parseFp(r.fp);
        let sKey = sortKeyFp(r.fp);
        if (!moTurnoverNodes[sKey]) moTurnoverNodes[sKey] = { label: pMonth, tax: 0, asmt: 0 };
        moTurnoverNodes[sKey].tax += (r['Taxable Value'] || 0);
        moTurnoverNodes[sKey].asmt += (r['Assesment Value'] || 0);
      });
    });

    let moKeys2 = Object.keys(moTurnoverNodes).sort((a, b) => parseInt(a) - parseInt(b));
    let xAxis2 = moKeys2.map(k => moTurnoverNodes[k].label);

    c2.setOption({
      backgroundColor: getBg(),
      tooltip: { trigger: 'axis', valueFormatter: v => '₹' + fmtR(v) },
      legend: { textStyle: { color: getTextColor() } },
      grid: { left: 65, right: 30, top: 40, bottom: 40 },
      xAxis: { type: 'category', data: xAxis2, axisLabel: { color: getTextColor() }, splitLine: { show: false } },
      yAxis: { type: 'value', axisLabel: { formatter: v => fmtR(v), color: getTextColor() }, splitLine: { lineStyle: { color: getSplitLine() } } },
      series: [
        { name: 'Taxable Val', type: 'line', smooth: true, data: moKeys2.map(k => moTurnoverNodes[k].tax), lineStyle: { width: 3, color: '#06b6d4' }, symbolSize: 6 },
        { name: 'Assessmnt Val', type: 'line', smooth: true, data: moKeys2.map(k => moTurnoverNodes[k].asmt), lineStyle: { width: 3, color: '#8b5cf6', type: 'dashed' }, symbolSize: 6 }
      ]
    });


    // CHART 2.5: Monthly stacked chart for HSN Turn over (from hsnMonths)
    let moHsnNodes = {};
    let allHsnSet = new Set();
    hsnMonths.forEach(m => {
      let pMonth = parseFp(m.month);
      let sKey = sortKeyFp(m.month);
      if (!moHsnNodes[sKey]) moHsnNodes[sKey] = { label: pMonth, hsn: {} };
      m.hsn_data.forEach(h => {
        let code = String(h.hsn_code);
        allHsnSet.add(code);
        moHsnNodes[sKey].hsn[code] = (moHsnNodes[sKey].hsn[code] || 0) + (h.values[1] || 0);
      });
    });

    let moKeys25 = Object.keys(moHsnNodes).sort((a, b) => parseInt(a) - parseInt(b));
    let xAxis25 = moKeys25.map(k => moHsnNodes[k].label);

    let series25 = [];
    let barColorIdx = 0;
    Array.from(topHsnCodes).forEach(hsnCode => {
      series25.push({
        name: 'HSN ' + hsnCode, type: 'bar', stack: 'total', barMaxWidth: 40,
        itemStyle: { color: PALS[(barColorIdx * 2) % PALS.length] },
        data: moKeys25.map(k => moHsnNodes[k].hsn[hsnCode] || 0)
      });
      barColorIdx++;
    });

    let otherData25 = moKeys25.map(k => {
      let mOther = 0;
      Object.keys(moHsnNodes[k].hsn).forEach(code => {
        if (!topHsnCodes.has(code)) mOther += moHsnNodes[k].hsn[code];
      });
      return mOther;
    });

    if (otherData25.some(v => v > 0)) {
      series25.push({
        name: 'Other', type: 'bar', stack: 'total', barMaxWidth: 40,
        itemStyle: { color: '#94a3b8' },
        data: otherData25
      });
    }

    c25.setOption({
      backgroundColor: getBg(), tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => '₹' + fmtR(v) },
      legend: { type: 'scroll', textStyle: { color: getTextColor() }, padding: [0, 20] },
      grid: { left: 65, right: 30, top: 50, bottom: 40 },
      xAxis: { type: 'category', data: xAxis25, axisLabel: { color: getTextColor() } },
      yAxis: { type: 'value', axisLabel: { formatter: v => fmtR(v), color: getTextColor() }, splitLine: { lineStyle: { color: getSplitLine() } } },
      series: series25
    });

    // CHART 3: BASIC SANKEY, grouping < 2%
    let sBasicNodes = new Set();
    let sBasicLinks = [];

    moKeys25.forEach(k => {
      let monthLabel = moHsnNodes[k].label;
      sBasicNodes.add(monthLabel);

      let moOther = 0;
      Object.keys(moHsnNodes[k].hsn).forEach(code => {
        let val = moHsnNodes[k].hsn[code];
        if (topHsnCodes.has(code)) {
          sBasicNodes.add('HSN ' + code);
          sBasicLinks.push({ source: monthLabel, target: 'HSN ' + code, value: val });
        } else {
          moOther += val;
        }
      });
      if (moOther > 0) {
        sBasicNodes.add('Other');
        sBasicLinks.push({ source: monthLabel, target: 'Other', value: moOther });
      }
    });

    let sBasicNodesMap = Array.from(sBasicNodes).map(n => ({ name: n }));

    c3.setOption({
      backgroundColor: getBg(), color: PALS,
      tooltip: { trigger: 'item', formatter: p => p.dataType === 'edge' ? p.data.source + ' → ' + p.data.target + '<br/>₹' + fmtR(p.value) : p.name },
      series: [{
        type: 'sankey', layout: 'none', focusNodeAdjacency: 'allEdges',
        nodeAlign: 'justify', data: sBasicNodesMap, links: sBasicLinks,
        label: { color: getTextColor(), fontSize: 11 },
        lineStyle: { color: 'gradient', curveness: 0.5, opacity: 0.4 }
      }]
    });


    // CHART 3.5: SANKEY ThemeRiver flow, mapping to HSN, grouping < 2%
    let sRiverNodesMap = [];
    let sRiverLinks = [];

    let hsnColors = {};
    let colorIdx = 0;
    Array.from(topHsnCodes).forEach(hsn => { hsnColors[hsn] = PALS[(colorIdx * 2) % PALS.length]; colorIdx++; });
    hsnColors['Other'] = '#94a3b8';

    moKeys25.forEach((mKey, dIdx) => {
      // Collect values for this month across our grouped categories
      let mVals = {};
      Object.keys(moHsnNodes[mKey].hsn).forEach(code => {
        let cat = topHsnCodes.has(code) ? ('HSN ' + code) : 'Other';
        mVals[cat] = (mVals[cat] || 0) + moHsnNodes[mKey].hsn[code];
      });

      let categories = Array.from(topHsnCodes).map(c => 'HSN ' + c);
      categories.push('Other');

      categories.forEach(hsnCat => {
        let val = mVals[hsnCat] || 0;
        let prevVal = 0;
        let nextVal = 0;

        if (dIdx > 0) {
          let pKey = moKeys25[dIdx - 1];
          Object.keys(moHsnNodes[pKey].hsn).forEach(code => {
            if ((topHsnCodes.has(code) ? 'HSN ' + code : 'Other') === hsnCat) prevVal += moHsnNodes[pKey].hsn[code];
          });
        }

        if (dIdx < moKeys25.length - 1) {
          let nKey = moKeys25[dIdx + 1];
          Object.keys(moHsnNodes[nKey].hsn).forEach(code => {
            if ((topHsnCodes.has(code) ? 'HSN ' + code : 'Other') === hsnCat) nextVal += moHsnNodes[nKey].hsn[code];
          });
        }

        if (val > 0 || prevVal > 0 || nextVal > 0) {
          sRiverNodesMap.push({
            name: mKey + '_' + hsnCat,
            depth: dIdx,
            value: val || 0.01,
            itemStyle: { color: hsnColors[hsnCat.replace('HSN ', '')] || hsnColors['Other'], borderColor: 'transparent' },
            label: { formatter: hsnCat }
          });
        }

        if (dIdx < moKeys25.length - 1) {
          let nextMKey = moKeys25[dIdx + 1];
          if (val > 0 || nextVal > 0) {
            sRiverLinks.push({
              source: mKey + '_' + hsnCat,
              target: nextMKey + '_' + hsnCat,
              value: Math.max(val, nextVal) > 0 ? Math.max(val, nextVal) : 0.01,
              lineStyle: { color: hsnColors[hsnCat.replace('HSN ', '')] || hsnColors['Other'], opacity: 0.4 }
            });
          }
        }
      });
    });

    c35.setOption({
      backgroundColor: getBg(),
      tooltip: {
        trigger: 'item',
        formatter: function (p) {
          if (p.dataType === 'node') {
            let arr = p.name.split('_');
            return 'Group: <b>' + arr[1] + '</b><br/>Value: ₹' + fmtR(p.value);
          }
          return 'Flow Value: ₹' + fmtR(p.value);
        }
      },
      grid: { bottom: 40, left: 20, right: 10 },
      xAxis: {
        type: 'category',
        data: moKeys25.map(k => moHsnNodes[k].label),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: getTextColor(), margin: 5, fontWeight: 'bold' },
        splitLine: { show: false }
      },
      yAxis: { show: false },
      series: [{
        type: 'sankey', layout: 'none',
        left: 20, right: 20, top: 20, bottom: 40,
        nodeAlign: 'left',
        nodeWidth: 14, nodeGap: 15,
        data: sRiverNodesMap, links: sRiverLinks,
        label: { color: '#fff', fontSize: 10, position: 'inside', fontWeight: 'bold' },
        lineStyle: { curveness: 0.4 }
      }]
    });


    // CHART 4: FY turnover stacked bar chart(monthly)
    // We aggregate Taxable Value across ALL FYs month-by-month for visual comparison
    let multFyMoNodes = {};
    neoData.relations_by_fy.forEach(yrBlock => {
      yrBlock.neighbors.forEach(n => {
        n.relations.forEach(r => {
          let theMonth = r.Month || "Unknown"; // e.g. "April"
          if (!multFyMoNodes[theMonth]) multFyMoNodes[theMonth] = {};
          multFyMoNodes[theMonth]['FY ' + yrBlock.fy] = (multFyMoNodes[theMonth]['FY ' + yrBlock.fy] || 0) + (r['Taxable Value'] || 0);
        });
      });
    });

    let chart4x = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];
    // Filter down to months that exist in our data map
    chart4x = chart4x.filter(mx => multFyMoNodes[mx]);

    let fyList = neoData.relations_by_fy.map(x => 'FY ' + x.fy).sort();
    let series4 = fyList.map((fyName, i) => {
      return {
        name: fyName, type: 'bar', stack: 'total', barMaxWidth: 40,
        itemStyle: { color: PALS[i % PALS.length] },
        data: chart4x.map(mx => multFyMoNodes[mx]?.[fyName] || 0)
      }
    });

    c4.setOption({
      backgroundColor: getBg(), tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => '₹' + fmtR(v) },
      legend: { textStyle: { color: getTextColor() } },
      grid: { left: 65, right: 20, top: 40, bottom: 40 },
      xAxis: { type: 'category', data: chart4x.map(m => m.substring(0, 3)), axisLabel: { color: getTextColor() } },
      yAxis: { type: 'value', axisLabel: { formatter: v => fmtR(v), color: getTextColor() }, splitLine: { lineStyle: { color: getSplitLine() } } },
      series: series4
    });


    // CHART 4.5: Top 5 HSN Current FY vs Overall
    let currHsnTotal = {};
    hsnMonths.forEach(m => m.hsn_data.forEach(h => {
      currHsnTotal[h.hsn_code] = (currHsnTotal[h.hsn_code] || 0) + (h.values[1] || 0);
    }));

    let allHsnTotal = {};
    neoData.hsn_by_fy.forEach(yr => {
      yr.monthly_hsn.forEach(m => {
        m.hsn_data.forEach(h => {
          allHsnTotal[h.hsn_code] = (allHsnTotal[h.hsn_code] || 0) + (h.values[1] || 0);
        });
      });
    });

    // Getting Top 5 across ALL years
    let top5All = Object.keys(allHsnTotal).sort((a, b) => allHsnTotal[b] - allHsnTotal[a]).slice(0, 5);

    // We plot these Top 5 on X axis, showing their Current FY val vs Overall Val
    c45.setOption({
      backgroundColor: getBg(), tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => '₹' + fmtR(v) },
      legend: { textStyle: { color: getTextColor() } },
      grid: { left: 65, right: 20, top: 40, bottom: 40 },
      xAxis: { type: 'value', axisLabel: { formatter: v => fmtR(v), color: getTextColor() }, splitLine: { lineStyle: { color: getSplitLine() } } },
      yAxis: { type: 'category', data: top5All.map(c => 'HSN ' + c), axisLabel: { color: getTextColor() } },
      series: [
        { name: 'Overall (All FYs)', type: 'bar', itemStyle: { color: '#6366f1' }, data: top5All.map(c => allHsnTotal[c]) },
        { name: 'This FY (' + fy + ')', type: 'bar', itemStyle: { color: '#10b981' }, data: top5All.map(c => currHsnTotal[c] || 0) }
      ]
    });

  }

  // --- Initialize and Render ---
  initCharts();
  renderDashboard(currentFY);

});
