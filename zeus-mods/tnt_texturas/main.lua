-- TNT con texturas propias para Zeus (26.2/26.3).
-- Bloque nuevo con texturas laterales/superior/inferior en textures/.
-- Clic derecho (sin agacharte) lo enciende: invoca un TNT primado real
-- de Minecraft con Fuse:80 y retira el bloque. Agachado + clic derecho
-- no enciende, para poder colocar bloques contra el.

local tntId = blocks.register("tnt", {
  name = "TNT (texturas propias)",
  texture = {
    side = "textures/tnt_side.png",
    top = "textures/tnt_top.png",
    bottom = "textures/tnt_bottom.png",
  },
  hardness = 0,
  sound = "sand",
  flammable = true,
  tab = "redstone_blocks",
  onUse = function(e)
    if e.sneaking then return end
    local x = math.floor(e.x)
    local y = math.floor(e.y)
    local z = math.floor(e.z)
    commands.run(string.format("setblock %d %d %d minecraft:air", x, y, z))
    commands.run(string.format("summon minecraft:tnt %d %d %d {Fuse:80}", x, y, z), function(ok, output)
      if not ok then
        chat.print("No se pudo encender el TNT: " .. tostring(output or "sin detalle"))
      end
    end)
  end,
})

-- Receta clasica del TNT de vainilla: 5 de polvora y 4 de arena.
recipes.shaped({
  pattern = { "GSG", "SGS", "GSG" },
  key = {
    G = "minecraft:gunpowder",
    S = "minecraft:sand",
  },
  result = "tnt",
})

print("TNT con texturas cargado: " .. tntId .. " (prueba con /give @s " .. tntId .. ")")
