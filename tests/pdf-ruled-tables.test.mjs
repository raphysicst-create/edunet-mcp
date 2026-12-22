import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePdf} from 'kordoc';
import {OPS} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {restoreRuledStandardCells,restorePdfRulingSpans,paintedLines} from '../dist/worker/parsers/pdf-ruled-tables.js';
import {extractAchievements} from '../dist/worker/achievement/extract.js';
import {codePattern} from '../dist/worker/achievement/profile.js';

const cell=(text,colSpan=1)=>({text,rowSpan:1,colSpan});
const fixture=()=>({type:'table',bbox:{page:1,x:0,y:0,width:300,height:140},table:{rows:7,cols:3,cells:[
 [cell('성취기준'),cell('성취기준별 성취수준',2),cell('')],
 [cell(''),cell('A'),cell('근거를 비교한다.')],
 [cell('[9과01-01] 실험의'),cell('B'),cell('근거를 찾는다.')],
 [cell('결과를 설명한다.'),cell('C'),cell('결과를 읽는다.')],
 [cell(''),cell('D'),cell('결과를 나열한다.')],
 [cell(''),cell('E'),cell('결과를 확인한다.')],
 [cell('[9과01-02] 다른 실험.'),cell('A'),cell('다른 설명.')],
]}});
const rulings=()=>[...Array.from({length:8},(_,i)=>({x1:[0,1,6,7].includes(i)?0:100,y1:140-i*20,x2:300,y2:140-i*20})),{x1:100,y1:140,x2:100,y2:0},{x1:120,y1:120,x2:120,y2:0}];
function blocks(table){let n=3;return table.table.cells.flatMap((row,r)=>row.map((cell,c)=>({text:cell.text,kind:'table_cell',rowSpan:cell.rowSpan,columnSpan:cell.colSpan,location:{block:n++,page:1,table:1,row:r+1,column:c+1}}))).filter(b=>b.text||b.location.column!==1);}
function document(table){return {parserName:'test',parserVersion:'1',documentExtractionComplete:true,warnings:[],blocks:[
 {text:'중학교 과학 성취수준',kind:'heading',location:{block:1,page:1}},
 {text:'초‧중학교 국어, 수학, 사회, 과학, 영어(초1~중3)에서 최소 기준이 제시된다.',kind:'heading',location:{block:2,page:1}},
 ...blocks(table),
]};}

test('painted ruling geometry restores the whole merged standard for all five levels without cross-standard leakage',()=>{
 const table=fixture();assert.equal(restoreRuledStandardCells(table,rulings()),true);assert.equal(table.table.cells[1][0].rowSpan,5);
 const result=extractAchievements(document(table),'hash');const records=result.records.filter(r=>r.achievementStandardCode?.raw==='[9과01-01]');
 assert.deepEqual(records.map(r=>r.achievementLevel.rawLabel),['A','B','C','D','E']);
 assert.ok(records.every(r=>r.subject.raw==='과학'&&r.grade.raw==='중학교'));
 assert.ok(records.every(r=>r.achievementStandardText.normalized==='실험의 결과를 설명한다.'));
 assert.equal(result.records.find(r=>r.achievementStandardCode.raw==='[9과01-02]').description.raw,'다른 설명.');
});

test('elective-course tables titled 교육과정 성취기준 use the same ruling evidence; other titles do not',()=>{
 for(const [title,accepted] of [['교육과정 성취기준',true],['교육과정\n성취기준',true],['관련 성취기준',false],['교육과정 성취기준 해설',false]]) {
  const table=fixture();table.table.cells[0][0].text=title;
  assert.equal(restoreRuledStandardCells(table,rulings()),accepted,title);
  const records=extractAchievements(document(table),'hash').records.filter(r=>r.achievementStandardCode?.raw==='[9과01-01]');
  assert.deepEqual(records.map(r=>r.achievementLevel.rawLabel),accepted?['A','B','C','D','E']:[],title);
 }
});

test('missing or inconsistent ruling evidence never guesses a merged cell from the level sequence',()=>{
 for(const lines of [[],rulings().filter(l=>l.y1!==120),[...rulings(),{x1:20,y1:100,x2:110,y2:100}]]) {
  const table=fixture(),before=JSON.stringify(table);assert.equal(restoreRuledStandardCells(table,lines),false);assert.equal(JSON.stringify(table),before);
  assert.equal(extractAchievements(document(table),'hash').records.length,0);
 }
});

test('only painted straight paths are considered; transforms and save/restore preserve coordinates',()=>{
 const lines=paintedLines({fnArray:[OPS.save,OPS.transform,OPS.constructPath,OPS.stroke,OPS.restore,OPS.constructPath,OPS.endPath],argsArray:[[],[1,0,0,1,100,200],[[OPS.moveTo,OPS.lineTo],[0,0,20,0]],[],[],[[OPS.moveTo,OPS.lineTo],[0,0,99,0]],[]]});
 assert.deepEqual(lines,[{x1:100,y1:200,x2:120,y2:200}]);
});

test('independent painted description spans preserve shared A/B and C/D text and evidence anchors',()=>{
 const table=fixture();
 table.table.cells[1][2].text='공통 첫 설명.';table.table.cells[2][2].text='';
 table.table.cells[3][2].text='공통 둘째';table.table.cells[4][2].text='설명.';
 const lines=rulings().map(l=>[100,60].includes(l.y1)&&l.y1===l.y2?{...l,x2:120}:l);
 assert.equal(restoreRuledStandardCells(table,lines),true);
 assert.equal(table.table.cells[1][2].rowSpan,2);assert.equal(table.table.cells[3][2].rowSpan,2);
 const records=extractAchievements(document(table),'hash').records.filter(r=>r.achievementStandardCode?.raw==='[9과01-01]');
 assert.deepEqual(records.map(r=>r.description.normalized),['공통 첫 설명.','공통 첫 설명.','공통 둘째 설명.','공통 둘째 설명.','결과를 확인한다.']);
 assert.equal(records[0].description.evidence[0].location.row,records[1].description.evidence[0].location.row);
});

test('an incomplete line inside a description cell rejects the whole repair without mutations',()=>{
 const table=fixture(),before=JSON.stringify(table);
 const lines=rulings().map(l=>l.y1===100&&l.y2===100?{...l,x2:170}:l);
 assert.equal(restoreRuledStandardCells(table,lines),false);assert.equal(JSON.stringify(table),before);
});

test('explicit parenthesized subject codes remain literal and malformed parentheses are rejected',()=>{
 const table=fixture();table.table.cells[2][0].text='[9사(지리)01-01] 자료의';
 assert.equal(restoreRuledStandardCells(table,rulings()),true);
 const records=extractAchievements(document(table),'hash').records.filter(r=>r.achievementStandardCode?.raw==='[9사(지리)01-01]');
 assert.equal(records.length,5);assert.ok(records.every(r=>r.achievementStandardCode.normalized==='[9사(지리)01-01]'));
 for(const code of ['[9사(지리01-01]','[9사)지리(01-01]','[9사((지리))01-01]'])assert.equal(codePattern.test(code),false);
});

test('numbered common-course codes preserve the original course separator',()=>{
 const table=fixture();table.table.cells[2][0].text='[10공영1-01-01] 내용을';
 assert.equal(restoreRuledStandardCells(table,rulings()),true);
 const records=extractAchievements(document(table),'hash').records.filter(r=>r.achievementStandardCode?.raw==='[10공영1-01-01]');
 assert.equal(records.length,5);assert.ok(records.every(r=>r.achievementStandardCode.normalized==='[10공영1-01-01]'));
 assert.equal(codePattern.test('[10공영12-01-01]'),false);
});

test('explicit HWP spans support the statement header without guessing standard ownership',()=>{
 const table=fixture();table.table.cells[0][1].text='성취기준별 성취수준 진술';
 table.table.cells[1][0]={...cell('[10한사1-01-01] 자료를 읽는다.'),rowSpan:5};
 table.table.cells[2][0].text='';table.table.cells[3][0].text='';
 const records=extractAchievements(document(table),'hash').records.filter(r=>r.achievementStandardCode?.raw==='[10한사1-01-01]');
 assert.deepEqual(records.map(r=>r.achievementLevel.rawLabel),['A','B','C','D','E']);
 assert.ok(records.every(r=>r.achievementStandardText.raw==='자료를 읽는다.'));
 table.table.cells[1][0].rowSpan=1;
 assert.equal(extractAchievements(document(table),'hash').records.length,0);
});

test('statement-header PDF repair still requires actual painted boundaries',()=>{
 const table=fixture();table.table.cells[0][1].text='성취기준별 성취수준 진술';
 const unsupported=structuredClone(table);
 assert.equal(restoreRuledStandardCells(unsupported,[]),false);
 assert.equal(extractAchievements(document(unsupported),'hash').records.length,0);
 assert.equal(restoreRuledStandardCells(table,rulings()),true);
 assert.equal(extractAchievements(document(table),'hash').records.filter(r=>r.achievementStandardCode?.raw==='[9과01-01]').length,5);
});

test('unrecognized statement suffixes and unreported column spans do not become level headers',()=>{
 for(const [text,span] of [['성취기준별 성취수준 진술 예시',2],['성취기준별 성취수준 진술',1]]) {
  const table=fixture();assert.equal(restoreRuledStandardCells(table,rulings()),true);
  table.table.cells[0][1].text=text;table.table.cells[0][1].colSpan=span;
  assert.ok(extractAchievements(document(table),'hash').records.every(r=>!r.achievementLevel));
 }
});

/** One page with a ruled three-column table whose first column is one tall cell split over two label rows. */
function tablePdf([x0,y0,x1,y1]) {
 const lines=[[100,600,500,600],[100,570,500,570],[180,540,500,540],[100,510,500,510],[100,480,500,480],[100,450,500,450],[180,600,180,450],[230,570,230,450]];
 const words=[[110,580,'Standard'],[240,580,'Achievement levels'],[110,550,'Code one explains'],[110,520,'the first result'],[200,550,'A'],[240,550,'Explains the result in detail.'],[200,520,'B'],[240,520,'Explains the result.'],[110,490,'Code two'],[200,490,'A'],[240,490,'Compares two results.'],[110,460,'Code three'],[200,460,'A'],[240,460,'Lists the results.']];
 const content=`0.5 w\n${lines.map(([a,b,c,d])=>`${a} ${b} m ${c} ${d} l S`).join('\n')}\nBT /F1 9 Tf\n${words.map(([x,y,t])=>`1 0 0 1 ${x} ${y} Tm (${t}) Tj`).join('\n')}\nET`;
 const objects=['<</Type/Catalog/Pages 2 0 R>>','<</Type/Pages/Kids[3 0 R]/Count 1>>',`<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/CropBox[${x0} ${y0} ${x1} ${y1}]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>`,`<</Length ${content.length}>>stream\n${content}\nendstream`,'<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'];
 let pdf='%PDF-1.4\n';const offsets=objects.map((object,i)=>{const at=pdf.length;pdf+=`${i+1} 0 obj\n${object}\nendobj\n`;return at;});
 const xref=pdf.length;pdf+=`xref\n0 6\n0000000000 65535 f \n${offsets.map(o=>`${String(o).padStart(10,'0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
 return new Uint8Array(Buffer.from(pdf,'latin1'));
}

test('table boxes and painted rulings share one origin when the visible page is cropped',async()=>{
 // Seen in an official elective-course PDF whose page box starts at (8.5, 8.5).
 for(const crop of [[0,0,600,800],[30,40,580,780]]) {
  const bytes=tablePdf(crop);
  const parsed=await parsePdf(Uint8Array.from(bytes).buffer,{ocr:false,formulaOcr:false,tables:true,keepTrailingEmptyCols:true});
  const table=parsed.blocks.find(b=>b.type==='table');
  assert.ok(table?.bbox,String(crop));
  assert.ok(Math.abs(table.bbox.x-(100-crop[0]))<0.8&&Math.abs(table.bbox.y-(450-crop[1]))<0.8,`${crop}: ${JSON.stringify(table.bbox)}`);
  // The parser's own merge is irrelevant here: give the restorer the unmerged official layout.
  table.table={rows:5,cols:3,cells:[[cell('성취기준'),cell('성취기준별 성취수준',2),cell('')],[cell('[9과01-01] 결과를'),cell('A'),cell('자세히 설명한다.')],[cell('설명한다.'),cell('B'),cell('설명한다.')],[cell('[9과01-02] 비교한다.'),cell('A'),cell('비교한다.')],[cell('[9과01-03] 나열한다.'),cell('A'),cell('나열한다.')]]};
  assert.deepEqual(await restorePdfRulingSpans(bytes,[table]),[],String(crop));
  assert.deepEqual(table.table.cells.slice(1).map(row=>row[0].rowSpan),[2,1,1,1]);
  assert.equal(table.table.cells[1][0].text,'[9과01-01] 결과를\n설명한다.');
 }
});
