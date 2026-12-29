# Writes the manifests, items, textures and animations, then packs Flashbang.mcaddon.
# Run from anywhere: python3 build.py
import json, struct, zlib, os, zipfile
R=os.path.dirname(os.path.abspath(__file__))
for d in ('BP/items','BP/entities','RP/entity','RP/animations','RP/textures/items','RP/texts'): os.makedirs(f'{R}/{d}',exist_ok=True)
def w(p,o):
    open(f'{R}/{p}','w').write(json.dumps(o,indent=2)+'\n')
ids=['ff2b4a35-2820-4f5b-980b-8182e00206d7', 'd0555bd3-528a-4c1f-8b3a-ec8e21289ac2', '384f5705-6d9e-456b-8c0f-6725d4285ec7', 'e2ec8e89-775c-4247-9263-17561de3e960', 'f84d2957-4ac8-44a4-956a-95cb00608def']
ver=[1,1,0]; eng=[1,21,130]
w('BP/manifest.json',{"format_version":2,"header":{"name":"Flashbang","description":"Record, replay and film your gameplay.","uuid":ids[0],"version":ver,"min_engine_version":eng},
 "modules":[{"type":"data","uuid":ids[1],"version":ver},{"type":"script","language":"javascript","entry":"scripts/main.js","uuid":ids[2],"version":ver}],
 "dependencies":[{"module_name":"@minecraft/server","version":"2.4.0"},{"module_name":"@minecraft/server-ui","version":"2.0.0"},{"uuid":ids[3],"version":ver}]})
w('RP/manifest.json',{"format_version":2,"header":{"name":"Flashbang Resources","description":"Flashbang items and replay actor.","uuid":ids[3],"version":ver,"min_engine_version":eng},
 "modules":[{"type":"resources","uuid":ids[4],"version":ver}]})
items={"menu":("Flashbang Menu",(240,200,40)),"play":("Play / Pause",(60,200,90)),"speed":("Change Speed",(70,140,240)),"camera":("Place Camera",(220,70,70))}
shapes={
 "menu":["................"]*3+["..##########....","................"]*3+["................"]*7,
 "play":["................"]*3+[".....##.........",".....####.......",".....######.....",".....########...",".....########...",".....######.....",".....####.......",".....##........."]+["................"]*5,
 "speed":["................"]*4+["..#.....#.......","..###...###.....","..#####.#####...","..#####.#####...","..###...###.....","..#.....#......."]+["................"]*6,
 "camera":["................"]*4+["....####........",".#########......",".#########..##..",".####..####.##..",".###....#####...",".####..####.##..",".#########..##..",".#########......"]+["................"]*4,
}
def png(path,rows,col):
    raw=b''
    for y in range(16):
        raw+=b'\0'
        for x in range(16):
            on=rows[y][x]=='#'
            edge=x in(0,15) or y in(0,15)
            raw+=bytes((255,255,255,255)) if on else bytes((col[0]//2,col[1]//2,col[2]//2,255) if edge else (*col,255))
    c=lambda t,d: struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d))
    open(path,'wb').write(b'\x89PNG\r\n\x1a\n'+c(b'IHDR',struct.pack('>IIBBBBB',16,16,8,6,0,0,0))+c(b'IDAT',zlib.compress(raw))+c(b'IEND',b''))
atlas={}
for k,(name,col) in items.items():
    w(f'BP/items/{k}.json',{"format_version":"1.21.100","minecraft:item":{"description":{"identifier":f"fb:{k}","menu_category":{"category":"items"}},
      "components":{"minecraft:icon":f"fb_{k}","minecraft:display_name":{"value":name},"minecraft:max_stack_size":1,"minecraft:can_destroy_in_creative":False}}})
    png(f'{R}/RP/textures/items/fb_{k}.png',shapes[k],col); atlas[f"fb_{k}"]={"textures":f"textures/items/fb_{k}"}
w('RP/textures/item_texture.json',{"resource_pack_name":"flashbang","texture_name":"atlas.items","texture_data":atlas})
png(f'{R}/BP/pack_icon.png',shapes['camera'],(40,40,60)); png(f'{R}/RP/pack_icon.png',shapes['camera'],(40,40,60))
w('BP/entities/actor.json',{"format_version":"1.21.0","minecraft:entity":{"description":{"identifier":"fb:actor","is_spawnable":False,"is_summonable":True,
  "properties":{"fb:sneak":{"type":"bool","default":False,"client_sync":True},"fb:moving":{"type":"bool","default":False,"client_sync":True},"fb:speed":{"type":"float","range":[0.0,8.0],"default":1.0,"client_sync":True},
    "fb:skin":{"type":"int","range":[0,8],"default":0,"client_sync":True},"fb:slim":{"type":"bool","default":False,"client_sync":True}}},
  "components":{"minecraft:physics":{"has_gravity":False,"has_collision":False},"minecraft:damage_sensor":{"triggers":{"deals_damage":"no"}},
   "minecraft:pushable":{"is_pushable":False,"is_pushable_by_piston":False},"minecraft:collision_box":{"width":0.6,"height":1.8},"minecraft:health":{"value":20,"max":20},
   "minecraft:nameable":{"always_show":True},"minecraft:persistent":{}}}})
w('RP/entity/actor.entity.json',{"format_version":"1.10.0","minecraft:client_entity":{"description":{"identifier":"fb:actor",
  "materials":{"default":"entity_alphatest"},"textures":{"default":"textures/entity/steve",**{f"skin{i}":f"textures/flashbang/skin{i}" for i in range(1,9)}},
  "geometry":{"default":"geometry.humanoid.custom","slim":"geometry.humanoid.customSlim"},
  "animations":{"walk":"animation.fb.actor.walk","sneak":"animation.fb.actor.sneak","look":"animation.fb.actor.look","swing":"animation.fb.actor.swing"},
  "scripts":{"animate":["look",{"walk":"q.property('fb:moving')"},{"sneak":"q.property('fb:sneak')"}]},
  "render_controllers":["controller.render.fb_actor"],"enable_attachables":True}}})
s="math.cos(q.life_time * 360.0 * q.property('fb:speed') * 1.5) * 40.0"
w('RP/animations/actor.animation.json',{"format_version":"1.8.0","animations":{
 "animation.fb.actor.walk":{"loop":True,"bones":{"rightarm":{"rotation":[f"-({s})",0,0]},"leftarm":{"rotation":[s,0,0]},"rightleg":{"rotation":[s,0,0]},"leftleg":{"rotation":[f"-({s})",0,0]}}},
 "animation.fb.actor.sneak":{"loop":True,"bones":{"body":{"rotation":[28,0,0]},"head":{"position":[0,-3,0]},"rightleg":{"position":[0,0,4]},"leftleg":{"position":[0,0,4]},"rightarm":{"rotation":[20,0,0]},"leftarm":{"rotation":[20,0,0]}}},
 "animation.fb.actor.look":{"loop":True,"bones":{"head":{"rotation":["q.target_x_rotation","q.target_y_rotation",0]}}},
 "animation.fb.actor.swing":{"animation_length":0.3,"bones":{"rightarm":{"rotation":{"0.0":[0,0,0],"0.15":[-90,0,0],"0.3":[0,0,0]}}}}}})
# Skin slots. A file at skins/1.png ... skins/8.png is used; otherwise a plain coloured character.
def skin_png(path, shirt):
    px=[[(0,0,0,0)]*64 for _ in range(64)]
    def fill(x0,y0,x1,y1,c):
        for y in range(y0,y1):
            for x in range(x0,x1): px[y][x]=(*c,255)
    skin,hair,legs=(198,150,112),(60,40,30),(45,50,80)
    fill(0,0,32,16,skin); fill(8,0,16,8,hair); fill(0,8,32,10,hair); fill(24,8,32,16,hair)
    for x in (9,14): fill(x,12,x+1,13,(30,30,30))
    fill(16,16,40,32,shirt)
    for x,y in ((40,16),(32,48)): fill(x,y,x+16,y+16,shirt)
    for x,y in ((0,16),(16,48)): fill(x,y,x+16,y+16,legs)
    raw=b''.join(b'\0'+bytes(v for p in row for v in p) for row in px)
    c=lambda t,d: struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d))
    open(path,'wb').write(b'\x89PNG\r\n\x1a\n'+c(b'IHDR',struct.pack('>IIBBBBB',64,64,8,6,0,0,0))+c(b'IDAT',zlib.compress(raw))+c(b'IEND',b''))
os.makedirs(f'{R}/RP/textures/flashbang',exist_ok=True); os.makedirs(f'{R}/RP/render_controllers',exist_ok=True)
colours=[(200,60,60),(60,110,200),(60,160,80),(220,180,40),(140,70,180),(230,120,40),(40,170,170),(70,70,75)]
for i,colour in enumerate(colours,1):
    own=f'{R}/skins/{i}.png'; out=f'{R}/RP/textures/flashbang/skin{i}.png'
    if os.path.exists(own):
        open(out,'wb').write(open(own,'rb').read())
    else:
        skin_png(out,colour)
w('RP/render_controllers/actor.render_controllers.json',{"format_version":"1.8.0","render_controllers":{"controller.render.fb_actor":{
  "arrays":{"textures":{"Array.skins":["Texture.default"]+[f"Texture.skin{i}" for i in range(1,9)]},"geometries":{"Array.shapes":["Geometry.default","Geometry.slim"]}},
  "geometry":"Array.shapes[q.property('fb:slim')]","materials":[{"*":"Material.default"}],"textures":["Array.skins[q.property('fb:skin')]"]}}})
open(f'{R}/RP/texts/en_US.lang','w').write('entity.fb:actor.name=Actor\n')
w('RP/texts/languages.json',["en_US"])
with zipfile.ZipFile(f'{R}/Flashbang.mcaddon','w',zipfile.ZIP_DEFLATED) as z:
    for pack in ('BP','RP'):
        for folder,_,files in os.walk(f'{R}/{pack}'):
            for f in files: z.write(os.path.join(folder,f), os.path.relpath(os.path.join(folder,f),R))
