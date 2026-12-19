-- name: TNT Texturas Simple
-- id: tnt_texturas_simple
-- version: 1.0.0
-- permissions: commands
--
-- Variante de un solo archivo para diagnosticar: usa UNA textura de vainilla
-- (el lateral del TNT de Minecraft) para todas las caras, sin zip ni PNGs.
-- Si esta version si da el bloque, el problema esta en el paquete/texturas;
-- si tampoco aparece, el problema es de entorno (recarga o tipo de mundo).
-- Pegar en Mods -> Import mod -> Import pasted text y recargar la pagina.

blocks.register("tnt", {
  name = "TNT (texturas propias)",
  texture = "minecraft:block/tnt_side",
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

print("TNT simple cargado: bloque tnt_texturas_simple:tnt (prueba /give @s tnt_texturas_simple:tnt)")
