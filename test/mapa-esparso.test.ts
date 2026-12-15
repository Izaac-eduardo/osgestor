import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { parseMapaEquipamentos } from '../src/imports/mapa-equipamentos.js';

test('intervalo excessivo preserva dados e coordenadas sem expandir células vazias', async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Frota', 'Obra'], ['CT04', 'COAMO']]), 'Mapa');
  const zip = await JSZip.loadAsync(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
  const name = 'xl/worksheets/sheet1.xml';
  const xml = await zip.file(name)!.async('string');
  zip.file(name, xml.replace(/ref="[^"]+"/, 'ref="A1:XFD1048576"'));
  const rows = parseMapaEquipamentos(await zip.generateAsync({ type: 'nodebuffer' }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.chave, 'Mapa:2:A');
  assert.equal(rows[0]!.obra_original, 'COAMO');
});

test('formato RESUMO OBRAS usa somente MAPA DE EQUIPAMENTOS e rastreia identificações genéricas ignoradas', () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Frota', 'Obra'], ['LOCADO', 'COAMO'], ['FA01', 'COAMO']]), 'MAPA DE EQUIPAMENTOS');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['FA02', 'OUTRA']]), 'CAMINHÃ•ES');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['FA03', 'OUTRA']]), 'OBRA E QUEM ESTÁ');
  const rows = parseMapaEquipamentos(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
  assert.deepEqual(rows.map(row => row.frota_original), ['LOCADO', 'FA01']);
  assert.equal(rows[0]!.ignorada, true);
  assert.match(rows[0]!.motivo_ignorada!, /identificação genérica/i);
});
