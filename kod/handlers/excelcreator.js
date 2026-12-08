// Excel-export för Origos söklista och infofönster (exportUrl). Tar emot { lagernamn: [objekt, ...] }
// och svarar med en xlsx-fil med en rubrikrad och en rad per objekt för varje lager.
//
// Filen skapas i minnet och skickas direkt. Förut skrevs den till public/temp.xlsx, som alla kunde
// hämta på /temp.xlsx och där samtidiga exporter kunde få varandras data.
var express = require('express');
var fs = require('fs');
var path = require('path');
var router = express.Router();
var excel = require('exceljs');
var cors = require('cors')

router.use(cors());

// Den senaste exporten från den gamla versionen ligger kvar öppen för alla på /temp.xlsx.
for (const file of new Set([path.join(__dirname, '../public/temp.xlsx'), path.resolve('public/temp.xlsx')])) {
  fs.rm(file, { force: true }, (err) => { if (err) console.log('excelcreator: kunde inte ta bort ' + file + ': ' + err.message); });
}

router.post('/', postHandler);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Cellvärden: tal, text och sant/falskt som de är, annat som text.
function cell(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') return value;
  return JSON.stringify(value);
}

async function postHandler(req, res, next) {
  const layers = req.body;
  if (!isObject(layers) || !Object.values(layers).every((rows) => Array.isArray(rows) && rows.every(isObject))) {
    return res.status(400).json({ error: 'Skicka { lagernamn: [objekt, ...] } som JSON' });
  }

  try {
    const workbook = new excel.Workbook();
    const sheet = workbook.addWorksheet('MySheet');

    Object.entries(layers).forEach(([layerName, rows]) => {
      sheet.addRow([layerName]);
      // Alla objekts egenskaper, i den ordning de först förekommer, så att kolumnerna stämmer även
      // om objekten har olika egenskaper.
      const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
      sheet.addRow(columns);
      rows.forEach((row) => sheet.addRow(columns.map((column) => cell(row[column]))));
      sheet.addRow(); // add an empty row between each layer
    });

    const buffer = await workbook.xlsx.writeBuffer();
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="ExportedFeatures.xlsx"',
      'Cache-Control': 'no-store'
    });
    return res.send(Buffer.from(buffer));
  } catch (err) {
    return next(err);
  }
}

module.exports = router;
