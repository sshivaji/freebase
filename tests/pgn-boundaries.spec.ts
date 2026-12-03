import { test, expect } from '@playwright/test';
const source = '1.e4 e5 1-0 {end note} 1-0 $1\n\ufeff[Event "Second"]\n1.d4 * (1.c4 e5)\n\n1.Nf3 Nf6 1/2-1/2';
for (const bulk of [false, true]) test(`headerless result boundaries import and index every game (${bulk ? 'native' : 'row'})`, async ({ page }) => {
  await page.goto('./');
  const result = await page.evaluate(async ({bulk,source}) => {
    const base='/freebase/src/',{DatabaseClient}=await import(base+'database.ts'),{parseGame,mainline,START}=await import(base+'model.ts');
    const client=new DatabaseClient();
    try {
      const lib=await client.request('create',{name:'Bare PGN'});
      const imported=await client.request('import',{db:lib.id,files:[new File([source],'bare.pgn')],bulk});
      const list=await client.request('query',{db:lib.id});
      const games=[];
      for(const row of list.rows){const game=await client.request('get',{db:lib.id,id:row.id}),tree=parseGame(game.pgn);games.push({moves:mainline(tree).map((node:any)=>node.san),result:tree.headers.Result,nodes:tree.nodes.length,notes:tree.nodes.map((node:any)=>node.comment).join(' ')});}
      const root=await client.request('tree',{db:lib.id,fen:START});
      const fen=mainline(parseGame('1.Nf3 *'))[0].fen;
      const found=await client.request('query',{db:lib.id,search:{position:fen}});
      return {imported,games,count:list.count,moves:root.moves.map((move:any)=>move.san).sort(),found:found.count};
    } finally {client.close();}
  },{bulk,source});
  expect(result.count).toBe(3);expect(result.imported.imported).toBe(3);
  expect(result.games.map((game:any)=>game.moves)).toEqual([['e4','e5'],['d4'],['Nf3','Nf6']]);
  expect(result.games.map((game:any)=>game.result)).toEqual(['1-0','*','1/2-1/2']);
  expect(result.games[0].notes).toContain('end note');expect(result.games[1].nodes).toBe(4);
  expect(result.moves).toEqual(['Nf3','d4','e4']);expect(result.found).toBe(1);
});
test('headerless PGN public workflow opens each imported game',async({page})=>{
  await page.goto('./');
  await expect(page.getByRole('button',{name:'＋ Open database',exact:true})).toBeEnabled();
  await page.locator('input[type=file]').first().setInputFiles({name:'bare-games.pgn',mimeType:'text/plain',buffer:Buffer.from(source)});
  await expect(page.getByRole('status')).toContainText('3 games imported');
  const rows=page.locator('.fb-game-table tbody tr');
  await expect(rows).toHaveCount(3);
  await rows.nth(2).click();
  await page.getByRole('button',{name:'Next move',exact:true}).click();
  await expect(page.locator('.fb-navigation')).toContainText('♘f3');
  await rows.nth(1).click();
  await expect(page.locator('.fb-game')).toContainText('Second');
  await page.getByRole('button',{name:'Next move',exact:true}).click();
  await expect(page.locator('.fb-navigation')).toContainText('d4');
});
