-- TNT con texturas propias para Zeus (26.2/26.3).
-- Bloque nuevo con texturas propias en textures/ (laterales, superior e
-- inferior en PNG de 16x16). Clic derecho (sin agacharte) lo enciende:
-- invoca un TNT primado real de Minecraft con Fuse:80 y retira el bloque.
-- Agachado + clic derecho no enciende, para poder colocar bloques contra el.
--
-- v1.0.2: registro minimo calcado de los ejemplos oficiales de la guia
-- (sin capturar el valor devuelto por blocks.register y con la receta
-- protegida con pcall, para que un fallo de la receta nunca tumbe el bloque).

blocks.register("tnt", {
  name = "TNT (texturas propias)",
  texture = {
    all = "textures/tnt_side.png",
    top = "textures/tnt_top.png",
    bottom = "textures/tnt_bottom.png",
  },
  hardness = 0.5,
  sound = "sand",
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
local recipeOk, recipeErr = pcall(recipes.shaped, {
  pattern = { "GSG", "SGS", "GSG" },
  key = {
    G = "gunpowder",
    S = "sand",
  },
  result = "tnt",
})
if not recipeOk then
  print("Aviso: la receta del TNT no se pudo registrar: " .. tostring(recipeErr))
end

print("TNT con texturas cargado: bloque tnt_texturas:tnt (prueba /give @s tnt_texturas:tnt)")
