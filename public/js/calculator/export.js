/* Kalkulator: Izvoz u Excel (puni i osnovni) preko /api/export-xlsx. (dio public/app.js, učitava se prije njega) */

function estimateExportRowHeight(description, approxCharsPerLine = 58) {
  const text = String(description ?? "");
  const lineUnits = text
    .split(/\r?\n/)
    .reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / approxCharsPerLine)), 0);
  const minHeight = 21;
  const extraPerLine = 15;
  const maxHeight = 360;
  return Math.min(maxHeight, minHeight + Math.max(0, lineUnits - 1) * extraPerLine);
}
function estimateExportRowHeightForColumns(columns) {
  return Math.max(
    21,
    ...columns.map(({ text, chars }) => estimateExportRowHeight(text, chars))
  );
}
/** Tabela pripremljena u pregledniku (Excel XML) server pretvara u pravi .xlsx dokument. */
async function downloadXlsx(workbookXml, fileName, button) {
  const notify = (message, type) => {
    if (window.Tk && typeof window.Tk.showToast === "function") window.Tk.showToast(message, type);
    else if (type === "error") window.alert(message);
  };
  if (button) button.disabled = true;
  try {
    const response = await fetch("/api/export-xlsx", {
      method: "POST",
      headers: {
        "Content-Type": "application/xml;charset=utf-8",
        "X-File-Name": encodeURIComponent(fileName),
      },
      body: workbookXml,
    });
    if (!response.ok) throw new Error("export_failed");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    notify("Izvoz u Excel (.xlsx) nije uspio. Provjerite vezu sa serverom i pokušajte ponovo.", "error");
  } finally {
    if (button) button.disabled = false;
  }
}
function exportExcel() {
  const altColumnLabels = getAltColumnLabels();
  const categoriesInOrder = orderedCategories();
  categoriesInOrder.forEach((category) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    ensureCategoryRowCodes(categoryRows);
  });

  const vatRate = Math.max(0, toNum(vatRateInput.value));
  const { adjustedTotals } = computeCategoryTotals(categoriesInOrder);
  const sumNet = round2(categoriesInOrder.reduce((acc, category) => acc + (adjustedTotals.get(category) || 0), 0));
  const sumVat = round2((sumNet * vatRate) / 100);
  const sumGross = round2(sumNet + sumVat);
  const altTotals = ALT_SUMMARY_FIELDS.map(({ field }) => {
    const net = round2(rows.reduce((acc, row) => acc + rowAltTotal(row, field), 0));
    const vat = round2((net * vatRate) / 100);
    const gross = round2(net + vat);
    return { field, net, vat, gross };
  });

  const rowXml = [];
  let excelRow = 0;
  const pushRow = (xml) => {
    rowXml.push(xml);
    excelRow += 1;
    return excelRow;
  };

  pushRow('<Row ss:Height="28"><Cell ss:MergeAcross="13" ss:StyleID="sTitle"><Data ss:Type="String">SPECIFIKACIJA RADOVA</Data></Cell></Row>');
  rowXml.push(
    '<Row ss:Height="34">'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">R. Br.</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Opis</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Opis 2</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Jedinica mjere</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Kolicina</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Jedinicna cijena</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Iznos bez PDV</Data></Cell>'
    + `<Cell ss:StyleID="sHeaderAlt1"><Data ss:Type="String">${xmlEscape(altColumnLabels.altPrice1)}</Data></Cell>`
    + `<Cell ss:StyleID="sHeaderAlt1"><Data ss:Type="String">${xmlEscape(altColumnLabels.altTotal1)}</Data></Cell>`
    + `<Cell ss:StyleID="sHeaderAlt2"><Data ss:Type="String">${xmlEscape(altColumnLabels.altPrice2)}</Data></Cell>`
    + `<Cell ss:StyleID="sHeaderAlt2"><Data ss:Type="String">${xmlEscape(altColumnLabels.altTotal2)}</Data></Cell>`
    + `<Cell ss:StyleID="sHeaderAlt3"><Data ss:Type="String">${xmlEscape(altColumnLabels.altPrice3)}</Data></Cell>`
    + `<Cell ss:StyleID="sHeaderAlt3"><Data ss:Type="String">${xmlEscape(altColumnLabels.altTotal3)}</Data></Cell>`
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Opis</Data></Cell>'
    + "</Row>"
  );
  excelRow += 1;
  const subtotalRows = [];

  categoriesInOrder.forEach((category, index) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    const categoryTitle = `${toRoman(index + 1)} - ${String(category || "").toUpperCase()}`;
    pushRow(
      '<Row ss:Height="24">'
      + `<Cell ss:MergeAcross="13" ss:StyleID="sCategory"><Data ss:Type="String">${xmlEscape(categoryTitle)}</Data></Cell>`
      + "</Row>"
    );
    const firstDetailRow = excelRow + 1;
    categoryRows.forEach((row) => {
      const nonPriced = isNonPricedRow(row);
      const rowHeight = estimateExportRowHeightForColumns([
        { text: row.description, chars: 62 },
        { text: row.description2, chars: 32 },
        { text: row.altDescription, chars: 32 },
      ]);
      pushRow(
        `<Row ss:Height="${rowHeight}">`
        + `<Cell ss:StyleID="sCenter"><Data ss:Type="String">${xmlEscape(row.itemCode || "")}</Data></Cell>`
        + `<Cell ss:StyleID="sText"><Data ss:Type="String">${xmlEscape(row.description || "")}</Data></Cell>`
        + `<Cell ss:StyleID="sText"><Data ss:Type="String">${xmlEscape(row.description2 || "")}</Data></Cell>`
        + `<Cell ss:StyleID="sCenter"><Data ss:Type="String">${xmlEscape(row.unit || "")}</Data></Cell>`
        + (nonPriced ? '<Cell ss:StyleID="sNumber"/><Cell ss:StyleID="sMoney"/><Cell ss:StyleID="sMoney"/>' : `<Cell ss:StyleID="sNumber"><Data ss:Type="Number">${toNum(row.qty)}</Data></Cell><Cell ss:StyleID="sMoney"><Data ss:Type="Number">${round2(toNum(row.price))}</Data></Cell><Cell ss:StyleID="sMoney" ss:Formula="=ROUND(RC[-2]*RC[-1],2)"><Data ss:Type="Number">${rowNet(row)}</Data></Cell>`)
        + (nonPriced ? '<Cell ss:StyleID="sMoneyAlt1"/><Cell ss:StyleID="sMoneyAlt1"/>' : `<Cell ss:StyleID="sMoneyAlt1"><Data ss:Type="Number">${round2(toNum(row.altPrice1))}</Data></Cell><Cell ss:StyleID="sMoneyAlt1" ss:Formula="=ROUND(RC[-4]*RC[-1],2)"><Data ss:Type="Number">${rowAltTotal(row, "altPrice1")}</Data></Cell>`)
        + (nonPriced ? '<Cell ss:StyleID="sMoneyAlt2"/><Cell ss:StyleID="sMoneyAlt2"/>' : `<Cell ss:StyleID="sMoneyAlt2"><Data ss:Type="Number">${round2(toNum(row.altPrice2))}</Data></Cell><Cell ss:StyleID="sMoneyAlt2" ss:Formula="=ROUND(RC[-6]*RC[-1],2)"><Data ss:Type="Number">${rowAltTotal(row, "altPrice2")}</Data></Cell>`)
        + (nonPriced ? '<Cell ss:StyleID="sMoneyAlt3"/><Cell ss:StyleID="sMoneyAlt3"/>' : `<Cell ss:StyleID="sMoneyAlt3"><Data ss:Type="Number">${round2(toNum(row.altPrice3))}</Data></Cell><Cell ss:StyleID="sMoneyAlt3" ss:Formula="=ROUND(RC[-8]*RC[-1],2)"><Data ss:Type="Number">${rowAltTotal(row, "altPrice3")}</Data></Cell>`)
        + `<Cell ss:StyleID="sText"><Data ss:Type="String">${xmlEscape(row.altDescription || "")}</Data></Cell>`
        + "</Row>"
      );
    });
    const lastDetailRow = excelRow;
    const categoryDiscountRate = getCategoryDiscountRate(category);
    const categoryAdjustedTotal = adjustedTotals.get(category) || 0;
    const categoryAltTotals = ALT_PRICE_FIELDS.map((field) =>
      round2(categoryRows.reduce((acc, row) => acc + rowAltTotal(row, field), 0))
    );
    const subtotalFormula = categoryRows.length
      ? `=ROUND(SUM(R${firstDetailRow}C7:R${lastDetailRow}C7)*(1-${categoryDiscountRate}/100),2)`
      : "=0";
    const subtotalRow = pushRow(
      '<Row ss:Height="24">'
      + '<Cell ss:MergeAcross="5" ss:StyleID="sSubtotalLabel"><Data ss:Type="String">UKUPNO</Data></Cell>'
      + `<Cell ss:StyleID="sSubtotalValue" ss:Formula="${subtotalFormula}"><Data ss:Type="Number">${categoryAdjustedTotal}</Data></Cell>`
      + '<Cell ss:StyleID="sSubtotalLabel"><Data ss:Type="String"></Data></Cell>'
      + `<Cell ss:StyleID="sSubtotalValue"><Data ss:Type="Number">${categoryAltTotals[0]}</Data></Cell>`
      + '<Cell ss:StyleID="sSubtotalLabel"><Data ss:Type="String"></Data></Cell>'
      + `<Cell ss:StyleID="sSubtotalValue"><Data ss:Type="Number">${categoryAltTotals[1]}</Data></Cell>`
      + '<Cell ss:StyleID="sSubtotalLabel"><Data ss:Type="String"></Data></Cell>'
      + `<Cell ss:StyleID="sSubtotalValue"><Data ss:Type="Number">${categoryAltTotals[2]}</Data></Cell>`
      + '<Cell ss:StyleID="sSubtotalLabel"><Data ss:Type="String"></Data></Cell>'
      + "</Row>"
    );
    subtotalRows.push(subtotalRow);
  });

  pushRow("<Row/>");
  const sumNetFormula = subtotalRows.length
    ? `=SUM(${subtotalRows.map((rowIndex) => `R${rowIndex}C7`).join(",")})`
    : "=0";
  const sumNetRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="5" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Ukupno bez PDV-a</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryValue" ss:Formula="${sumNetFormula}"><Data ss:Type="Number">${sumNet}</Data></Cell>`
    + '<Cell ss:MergeAcross="6" ss:StyleID="sSummaryValue"><Data ss:Type="String"></Data></Cell>'
    + "</Row>"
  );
  const vatRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="5" ss:StyleID="sSummaryLabel"><Data ss:Type="String">PDV (%)</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryNumber"><Data ss:Type="Number">${vatRate}</Data></Cell>`
    + '<Cell ss:MergeAcross="6" ss:StyleID="sSummaryValue"><Data ss:Type="String"></Data></Cell>'
    + "</Row>"
  );
  const sumVatRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="5" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Iznos PDV-a</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryValue" ss:Formula="=ROUND(R${sumNetRow}C7*R${vatRow}C7/100,2)"><Data ss:Type="Number">${sumVat}</Data></Cell>`
    + '<Cell ss:MergeAcross="6" ss:StyleID="sSummaryValue"><Data ss:Type="String"></Data></Cell>'
    + "</Row>"
  );
  pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="5" ss:StyleID="sGrandTotalLabel"><Data ss:Type="String">Ukupno sa PDV-om</Data></Cell>'
    + `<Cell ss:StyleID="sGrandTotalValue" ss:Formula="=R${sumNetRow}C7+R${sumVatRow}C7"><Data ss:Type="Number">${sumGross}</Data></Cell>`
    + '<Cell ss:MergeAcross="6" ss:StyleID="sGrandTotalValue"><Data ss:Type="String"></Data></Cell>'
    + "</Row>"
  );

  pushRow("<Row/>");
  altTotals.forEach((altTotal, index) => {
    pushRow(
      "<Row>"
      + `<Cell ss:MergeAcross="12" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Cijena ${index + 1} bez PDV-a</Data></Cell>`
      + `<Cell ss:StyleID="sSummaryValueAlt${index + 1}"><Data ss:Type="Number">${altTotal.net}</Data></Cell>`
      + "</Row>"
    );
    pushRow(
      "<Row>"
      + `<Cell ss:MergeAcross="12" ss:StyleID="sSummaryLabelAlt${index + 1}"><Data ss:Type="String">PDV cijena ${index + 1}</Data></Cell>`
      + `<Cell ss:StyleID="sSummaryValueAlt${index + 1}"><Data ss:Type="Number">${altTotal.vat}</Data></Cell>`
      + "</Row>"
    );
    pushRow(
      "<Row>"
      + `<Cell ss:MergeAcross="12" ss:StyleID="sSummaryLabelAlt${index + 1}"><Data ss:Type="String">Cijena ${index + 1} sa PDV-om</Data></Cell>`
      + `<Cell ss:StyleID="sSummaryValueAlt${index + 1}"><Data ss:Type="Number">${altTotal.gross}</Data></Cell>`
      + "</Row>"
    );
  });

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Borders/>
   <Font ss:FontName="Calibri" ss:Size="11"/>
  </Style>
  <Style ss:ID="sTitle">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="14" ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#DCEAF8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt1">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#FDE4D8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt2">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#E3F0D9" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt3">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sCategory">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#EAF2F8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sText">
   <Alignment ss:Vertical="Top" ss:WrapText="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sCenter">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sNumber">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoney">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#FEF3EE" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#F0F7EA" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#EEF5FC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSubtotalLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSubtotalValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryNumber">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <NumberFormat ss:Format="#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FDE4D8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FEF3EE" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#E3F0D9" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#F0F7EA" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#EEF5FC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sGrandTotalLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sGrandTotalValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
 </Styles>
 <Worksheet ss:Name="Kalkulacija">
  <Table ss:DefaultColumnWidth="80" ss:DefaultRowHeight="16.5">
   <Column ss:AutoFitWidth="0" ss:Width="46"/>
   <Column ss:AutoFitWidth="0" ss:Width="420"/>
   <Column ss:AutoFitWidth="0" ss:Width="220"/>
   <Column ss:AutoFitWidth="0" ss:Width="76"/>
   <Column ss:AutoFitWidth="0" ss:Width="62"/>
   <Column ss:AutoFitWidth="0" ss:Width="84"/>
   <Column ss:AutoFitWidth="0" ss:Width="96"/>
   <Column ss:AutoFitWidth="0" ss:Width="78"/>
   <Column ss:AutoFitWidth="0" ss:Width="90"/>
   <Column ss:AutoFitWidth="0" ss:Width="78"/>
   <Column ss:AutoFitWidth="0" ss:Width="90"/>
   <Column ss:AutoFitWidth="0" ss:Width="78"/>
   <Column ss:AutoFitWidth="0" ss:Width="90"/>
   <Column ss:AutoFitWidth="0" ss:Width="220"/>
   ${rowXml.join("\n")}
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
   <PageSetup>
    <Layout x:Orientation="Landscape"/>
    <Header x:Margin="0.3"/>
    <Footer x:Margin="0.3"/>
    <PageMargins x:Bottom="0.5" x:Left="0.4" x:Right="0.4" x:Top="0.5"/>
   </PageSetup>
   <FitToPage/>
   <Print>
    <ValidPrinterInfo/>
    <PaperSizeIndex>9</PaperSizeIndex>
    <FitWidth>1</FitWidth>
    <FitHeight>0</FitHeight>
    <HorizontalResolution>600</HorizontalResolution>
    <VerticalResolution>600</VerticalResolution>
   </Print>
   <FreezePanes/>
   <FrozenNoSplit/>
   <SplitHorizontal>2</SplitHorizontal>
   <TopRowBottomPane>2</TopRowBottomPane>
   <ActivePane>2</ActivePane>
   <Zoom>90</Zoom>
  </WorksheetOptions>
 </Worksheet>
</Workbook>`;

  return downloadXlsx(workbookXml, `tender-kalkulacija-${new Date().toISOString().slice(0, 10)}.xlsx`, exportExcelBtn);
}
function exportBasicExcel() {
  const categoriesInOrder = orderedCategories();
  categoriesInOrder.forEach((category) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    ensureCategoryRowCodes(categoryRows);
  });

  const vatRate = Math.max(0, toNum(vatRateInput?.value));
  const sumNet = categoriesInOrder.reduce((acc, category) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    return round2(acc + categoryRows.reduce((rowAcc, row) => rowAcc + rowNet(row), 0));
  }, 0);
  const sumVat = round2((sumNet * vatRate) / 100);
  const sumGross = round2(sumNet + sumVat);

  const rowXml = [];
  let excelRow = 0;
  const pushRow = (xml) => {
    rowXml.push(xml);
    excelRow += 1;
    return excelRow;
  };
  const subtotalRows = [];

  pushRow('<Row ss:Height="28"><Cell ss:MergeAcross="5" ss:StyleID="sTitle"><Data ss:Type="String">SPECIFIKACIJA RADOVA</Data></Cell></Row>');
  pushRow(
    '<Row ss:Height="34">'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">R. Br.</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Opis</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Jedinica mjere</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Kolicina</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Jedinicna cijena</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Iznos bez PDV</Data></Cell>'
    + "</Row>"
  );

  categoriesInOrder.forEach((category, index) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    const categoryTitle = `${toRoman(index + 1)} - ${String(category || "").toUpperCase()}`;
    pushRow(
      '<Row ss:Height="24">'
      + `<Cell ss:MergeAcross="5" ss:StyleID="sCategory"><Data ss:Type="String">${xmlEscape(categoryTitle)}</Data></Cell>`
      + "</Row>"
    );

    categoryRows.forEach((row) => {
      const nonPriced = isNonPricedRow(row);
      const rowHeight = estimateExportRowHeight(row.description, 58);
      pushRow(
        `<Row ss:Height="${rowHeight}">`
        + `<Cell ss:StyleID="sCenter"><Data ss:Type="String">${xmlEscape(row.itemCode || "")}</Data></Cell>`
        + `<Cell ss:StyleID="sText"><Data ss:Type="String">${xmlEscape(row.description || "")}</Data></Cell>`
        + `<Cell ss:StyleID="sCenter"><Data ss:Type="String">${xmlEscape(row.unit || "")}</Data></Cell>`
        + (nonPriced ? '<Cell ss:StyleID="sNumber"/><Cell ss:StyleID="sMoney"/><Cell ss:StyleID="sMoney"/>' : `<Cell ss:StyleID="sNumber"><Data ss:Type="Number">${toNum(row.qty)}</Data></Cell><Cell ss:StyleID="sMoney"><Data ss:Type="Number">${round2(toNum(row.price))}</Data></Cell><Cell ss:StyleID="sMoney" ss:Formula="=ROUND(RC[-2]*RC[-1],2)"><Data ss:Type="Number">${rowNet(row)}</Data></Cell>`)
        + "</Row>"
      );
    });

    const categoryTotal = round2(categoryRows.reduce((acc, row) => acc + rowNet(row), 0));
    const subtotalRow = pushRow(
      '<Row ss:Height="24">'
      + '<Cell ss:MergeAcross="4" ss:StyleID="sSubtotalLabel"><Data ss:Type="String">UKUPNO</Data></Cell>'
      + `<Cell ss:StyleID="sSubtotalValue"><Data ss:Type="Number">${categoryTotal}</Data></Cell>`
      + "</Row>"
    );
    subtotalRows.push(subtotalRow);
  });

  pushRow("<Row/>");
  const sumNetFormula = subtotalRows.length
    ? `=SUM(${subtotalRows.map((rowIndex) => `R${rowIndex}C6`).join(",")})`
    : "=0";
  const sumNetRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="4" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Ukupno bez PDV-a</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryValue"><Data ss:Type="Number">${sumNet}</Data></Cell>`
    + "</Row>"
  );
  const vatRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="4" ss:StyleID="sSummaryLabel"><Data ss:Type="String">PDV (%)</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryNumber"><Data ss:Type="Number">${vatRate}</Data></Cell>`
    + "</Row>"
  );
  const sumVatRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="4" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Iznos PDV-a</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryValue"><Data ss:Type="Number">${sumVat}</Data></Cell>`
    + "</Row>"
  );
  pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="4" ss:StyleID="sGrandTotalLabel"><Data ss:Type="String">Ukupno sa PDV-om</Data></Cell>'
    + `<Cell ss:StyleID="sGrandTotalValue"><Data ss:Type="Number">${sumGross}</Data></Cell>`
    + "</Row>"
  );

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Borders/>
   <Font ss:FontName="Calibri" ss:Size="11"/>
  </Style>
  <Style ss:ID="sTitle">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="14" ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#DCEAF8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt1">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#FDE4D8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt2">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#E3F0D9" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt3">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sCategory">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#EAF2F8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sText">
   <Alignment ss:Vertical="Top" ss:WrapText="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sCenter">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sNumber">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoney">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#FEF3EE" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#F0F7EA" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#EEF5FC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSubtotalLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSubtotalValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryNumber">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <NumberFormat ss:Format="#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FDE4D8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FEF3EE" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#E3F0D9" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#F0F7EA" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#EEF5FC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sGrandTotalLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sGrandTotalValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
 </Styles>
 <Worksheet ss:Name="Kalkulacija osnovna">
  <Table ss:DefaultColumnWidth="80" ss:DefaultRowHeight="16.5">
   <Column ss:AutoFitWidth="0" ss:Width="50"/>
   <Column ss:AutoFitWidth="0" ss:Width="390"/>
   <Column ss:AutoFitWidth="0" ss:Width="82"/>
   <Column ss:AutoFitWidth="0" ss:Width="70"/>
   <Column ss:AutoFitWidth="0" ss:Width="94"/>
   <Column ss:AutoFitWidth="0" ss:Width="110"/>
   ${rowXml.join("\n")}
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
   <PageSetup>
    <Layout x:Orientation="Portrait"/>
    <Header x:Margin="0.3"/>
    <Footer x:Margin="0.3"/>
    <PageMargins x:Bottom="0.5" x:Left="0.4" x:Right="0.4" x:Top="0.5"/>
   </PageSetup>
   <FitToPage/>
   <Print>
    <ValidPrinterInfo/>
    <PaperSizeIndex>9</PaperSizeIndex>
    <FitWidth>1</FitWidth>
    <FitHeight>0</FitHeight>
    <HorizontalResolution>600</HorizontalResolution>
    <VerticalResolution>600</VerticalResolution>
   </Print>
   <FreezePanes/>
   <FrozenNoSplit/>
   <SplitHorizontal>2</SplitHorizontal>
   <TopRowBottomPane>2</TopRowBottomPane>
   <ActivePane>2</ActivePane>
   <Zoom>90</Zoom>
  </WorksheetOptions>
 </Worksheet>
</Workbook>`;

  return downloadXlsx(workbookXml, `tender-kalkulacija-osnovna-ukupno-${new Date().toISOString().slice(0, 10)}.xlsx`, exportBasicExcelBtn);
}
