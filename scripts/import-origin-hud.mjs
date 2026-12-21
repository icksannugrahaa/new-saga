// Export the client atlas entries used in battle. Run after building shared.
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { parseDds } from "../packages/shared/dist/index.js";

const shipping = "origin/extracted/src/src/io3DEngine/Shipping";
const tmp = mkdtempSync(join(tmpdir(), "san-hud-"));
const dest = "apps/web/public/assets/origin/hud";
function readPack(pack, filter) {
  execFileSync(process.execPath, ["scripts/unpack-iop.mjs", "--extract", shipping + "/" + pack + ".iop",
    "--filter", filter, "--out", tmp]);
}
const uint = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
function chunk(name, bytes) {
  const data = Buffer.concat([Buffer.from(name), bytes]);
  return Buffer.concat([uint(bytes.length), data, uint(crc32(data))]);
}
function exportSprite(name, sheet, rect) {
  const x = +rect.X, y = +rect.Y, w = +rect.Width, h = +rect.Height;
  if (!w || !h || x + w > sheet.width || y + h > sheet.height) throw Error("Bad rectangle " + name);
  const rows = Buffer.alloc((4*w + 1)*h);
  for (let i = 0; i < h; i++) {
    const start = 4*((y+i)*sheet.width+x);
    rows.set(sheet.rgba.subarray(start, start+4*w), (4*w+1)*i+1);
  }
  const header = Buffer.concat([uint(w), uint(h), Buffer.from([8,6,0,0,0])]);
  writeFileSync(join(dest, name + ".png"), Buffer.concat([
    Buffer.from("89504e470d0a1a0a","hex"), chunk("IHDR",header), chunk("IDAT",deflateSync(rows)), chunk("IEND",Buffer.alloc(0)),
  ]));
}
try {
  readPack("rs", "^xml/uiimageset[.]xml$");
  const xml = readFileSync(join(tmp,"xml/uiimageset.xml"),"latin1");
  const sets = new Map();
  for (const [,set,file,body] of xml.matchAll(/<Imageset Name="([^"]+)" File="([^"]+)"[^>]*>([\s\S]+?)<\/Imageset>/gi)) {
    sets.set(set,{file:file.toLowerCase(),body});
  }
  const assets = {
    SoldierIconPack001: Array.from({length: 18}, (_, i) => String(i+1).padStart(3, "0")),
    SoldierIconPack002: Array.from({length: 10}, (_, i) => String(i+19).padStart(3, "0")),
    BaseImage010: ["BlueHPGaugeBack","RedHPGaugeBack","BlueHPGauge","RedHPGauge","Skill_Command_Back"],
    BaseImage012: ["Score_Team_Vs"],
    BaseImage013: ["Score_Back","Score_Team_Number_Blue","Score_Team_Number_Red"],
    BaseImage002: ["iconeffect_1","changeui_x"],
    UIIconPack1: ["item_weapon","item_suit","item_head","item_cloak"],
    UIIconPack2: ["event_player_getitem_icon"],
  };
  for (const [i,slot] of ["weapon","armor","cap","cloak"].entries()) {
    assets["SkillIconPack"+(i+1)+"01"] = [...assets.SoldierIconPack001, ...assets.SoldierIconPack002].map(id=>"s"+id+"_"+slot);
  }
  const files = Object.keys(assets).map(key => sets.get(key).file.replace(".", "[.]"));
  readPack("map","^resource/texture/("+files.join("|")+")$");
  mkdirSync(dest,{recursive:true});
  for (const [key,names] of Object.entries(assets)) {
    const {file,body} = sets.get(key);
    const data = readFileSync(join(tmp,"resource/texture",file));
    const sheet = parseDds(data.buffer, data.byteOffset, data.length);
    for (const name of names) {
      const tag = body.match(new RegExp('<Image Name="'+name+'"[^>]+>'))?.[0];
      if (!tag) throw Error("Missing sprite "+key+"#"+name);
      const attrs = Object.fromEntries(Array.from(tag.matchAll(/(\w+)="([^"]+)"/g), m=>[m[1],m[2]]));
      exportSprite(name,sheet,attrs);
    }
  }
  console.log("Exported",Object.values(assets).flat().length,"battle sprites");
} finally {
  rmSync(tmp, {recursive:true,force:true});
}
