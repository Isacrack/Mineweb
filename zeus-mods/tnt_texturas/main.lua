-- TNT con texturas propias para Zeus (26.2/26.3): 10 tipos de TNT.
-- Cada tipo es un bloque nuevo con sus texturas en textures/ (laterales,
-- superior e inferior en PNG de 16x16). Clic derecho (sin agacharte) lo
-- activa segun su tipo; agachado + clic derecho no activa nada, para poder
-- colocar bloques contra el.
--
-- v1.0.3: registro calcado de los ejemplos oficiales (sin capturar el valor
-- devuelto por blocks.register) y recetas protegidas con pcall, para que un
-- fallo de una receta nunca tumbe el resto de bloques.

-- ---------- utilidades de encendido ----------

local function clearBlock(x, y, z)
  commands.run(string.format("setblock %d %d %d minecraft:air", x, y, z))
end

local function prime(x, y, z, nbt)
  commands.run(string.format("summon minecraft:tnt %d %d %d {%s}", x, y, z, nbt), function(ok, output)
    if not ok then
      chat.print("No se pudo encender el TNT: " .. tostring(output or "sin detalle"))
    end
  end)
end

local function burst(x, y, z, particle, count)
  commands.run(string.format("particle %s %d %d %d 0.6 0.6 0.6 0.05 %d", particle, x, y, z, count))
end

local function ignite(tipo, e)
  if e.sneaking then return end
  local x = math.floor(e.x)
  local y = math.floor(e.y)
  local z = math.floor(e.z)
  local kind = tipo.kind

  if kind == "nuclear" then
    clearBlock(x, y, z)
    for dx = -1, 1 do
      for dy = 0, 2 do
        for dz = -1, 1 do
          prime(x + dx, y + dy, z + dz, "Fuse:90")
        end
      end
    end
    burst(x, y + 1, z, "minecraft:flame", 30)
  elseif kind == "incendiaria" then
    for dx = -2, 2 do
      for dz = -2, 2 do
        commands.run(string.format(
          "execute if block %d %d %d minecraft:air run setblock %d %d %d minecraft:fire",
          x + dx, y, z + dz, x + dx, y, z + dz))
      end
    end
    clearBlock(x, y, z)
    prime(x, y, z, "Fuse:40")
    burst(x, y + 1, z, "minecraft:flame", 20)
  elseif kind == "hielo" then
    clearBlock(x, y, z)
    for dx = -3, 3 do
      for dy = -1, 1 do
        for dz = -3, 3 do
          commands.run(string.format(
            "execute if block %d %d %d minecraft:water run setblock %d %d %d minecraft:ice",
            x + dx, y + dy, z + dz, x + dx, y + dy, z + dz))
        end
      end
    end
    burst(x, y + 1, z, "minecraft:splash", 30)
  elseif kind == "empapada" then
    clearBlock(x, y, z)
    for dx = -2, 2 do
      for dy = -1, 1 do
        for dz = -2, 2 do
          commands.run(string.format(
            "execute if block %d %d %d minecraft:fire run setblock %d %d %d minecraft:air",
            x + dx, y + dy, z + dz, x + dx, y + dy, z + dz))
        end
      end
    end
    burst(x, y + 1, z, "minecraft:splash", 40)
    burst(x, y + 1, z, "minecraft:smoke", 10)
  elseif kind == "flash" then
    clearBlock(x, y, z)
    commands.run("effect give @s minecraft:blindness 3 10")
    commands.run(string.format(
      "execute positioned %d %d %d run effect give @e[distance=..8] minecraft:glowing 10 0",
      x, y, z))
    burst(x, y + 1, z, "minecraft:smoke", 40)
    burst(x, y + 1, z, "minecraft:flame", 20)
  elseif kind == "saltarina" then
    clearBlock(x, y, z)
    prime(x, y, z, "Fuse:70,Motion:[0.0,0.9,0.0]")
  elseif kind == "fiesta" then
    clearBlock(x, y, z)
    burst(x, y + 1, z, "minecraft:heart", 30)
    burst(x, y + 2, z, "minecraft:flame", 30)
    burst(x, y + 1, z, "minecraft:splash", 30)
    burst(x, y + 2, z, "minecraft:smoke", 15)
    commands.run(string.format(
      "execute positioned %d %d %d run playsound minecraft:entity.firework_rocket.launch master @a ~ ~ ~ 1 1",
      x, y, z))
  else
    -- clasica, rapida y lenta: TNT primado normal con mecha distinta
    clearBlock(x, y, z)
    prime(x, y, z, string.format("Fuse:%d", tipo.fuse or 80))
  end
end

-- ---------- los 10 tipos ----------

local tipos = {
  { id = "tnt",             name = "TNT (texturas propias)", tex = "tnt",             kind = "clasica" },
  { id = "tnt_rapida",      name = "TNT rapida",             tex = "tnt_rapida",      kind = "rapida",    fuse = 15 },
  { id = "tnt_lenta",       name = "TNT lenta",              tex = "tnt_lenta",       kind = "lenta",     fuse = 240 },
  { id = "tnt_nuclear",     name = "TNT nuclear",            tex = "tnt_nuclear",     kind = "nuclear" },
  { id = "tnt_incendiaria", name = "TNT incendiaria",        tex = "tnt_incendiaria", kind = "incendiaria" },
  { id = "tnt_hielo",       name = "TNT de hielo",           tex = "tnt_hielo",       kind = "hielo" },
  { id = "tnt_empapada",    name = "TNT empapada",           tex = "tnt_empapada",    kind = "empapada" },
  { id = "tnt_flash",       name = "TNT flash",              tex = "tnt_flash",       kind = "flash" },
  { id = "tnt_saltarina",   name = "TNT saltarina",          tex = "tnt_saltarina",   kind = "saltarina" },
  { id = "tnt_fiesta",      name = "TNT de fiesta",          tex = "tnt_fiesta",      kind = "fiesta" },
}

for _, tipo in ipairs(tipos) do
  local t = tipo
  blocks.register(t.id, {
    name = t.name,
    texture = {
      all = "textures/" .. t.tex .. "_side.png",
      top = "textures/" .. t.tex .. "_top.png",
      bottom = "textures/" .. t.tex .. "_bottom.png",
    },
    hardness = 0.5,
    sound = "sand",
    tab = "redstone_blocks",
    onUse = function(e)
      ignite(t, e)
    end,
  })
end

-- ---------- recetas ----------

local recetas = {
  { result = "tnt",             s = "sand" },
  { result = "tnt_rapida",      s = "gravel" },
  { result = "tnt_lenta",       s = "clay" },
  { result = "tnt_nuclear",     s = "netherite_scrap" },
  { result = "tnt_incendiaria", s = "fire_charge" },
  { result = "tnt_hielo",       s = "packed_ice" },
  { result = "tnt_empapada",    s = "wet_sponge" },
  { result = "tnt_flash",       s = "glowstone_dust" },
  { result = "tnt_saltarina",   s = "slime_ball" },
  { result = "tnt_fiesta",      s = "sugar" },
}

for _, receta in ipairs(recetas) do
  local ok, err = pcall(recipes.shaped, {
    pattern = { "GSG", "SGS", "GSG" },
    key = {
      G = "gunpowder",
      S = receta.s,
    },
    result = receta.result,
  })
  if not ok then
    print("Aviso: la receta de " .. receta.result .. " no se pudo registrar: " .. tostring(err))
  end
end

print("TNT con texturas cargado: 10 tipos de TNT (bloques tnt_texturas:tnt, tnt_texturas:tnt_rapida, ...)")
