-- name: Nombre y Skin (local)
-- version: 1.0.0
-- description: Tu nombre visible y tu skin, solo para ti (no cambian tu cuenta).

-- AVISO IMPORTANTE: la API Lua de Zeus no puede cambiar el nombre ni la skin
-- reales de tu cuenta (player.name() es de solo lectura y no hay setter de
-- skin; la identidad la pone la pantalla de perfil del propio juego). Este mod
-- cambia lo que ves TU: una etiqueta con tu nombre visible sobre tu cabeza en
-- tercera persona y una vista previa de tu skin cargada desde un PNG. En
-- multijugador, los demas jugadores siguen viendo tu nombre/skin del perfil.

settings.text("nombreVisible", {
  label = "Nombre visible",
  description = "Etiqueta sobre ti en tercera persona. Vacio = tu nombre real.",
  default = "",
})
settings.toggle("mostrarEtiqueta", {
  label = "Mostrar etiqueta",
  description = "Dibuja tu nombre visible sobre tu cabeza en tercera persona.",
  default = true,
})

local skinTex = nil
local skinName = ""

local function realName()
  if player.exists() then return player.name() end
  return ""
end

local function cleanName(text)
  local v = util.trim(text or "")
  v = v:gsub("\n.*$", "")
  if #v > 24 then v = v:sub(1, 24) end
  return v
end

local function visibleName()
  local custom = cleanName(settings.nombreVisible)
  if custom ~= "" then return custom end
  local real = realName()
  if real ~= "" then return real end
  return "Jugador"
end

local function skinRegion(ctx, tex, x, y, w, h, u0, v0, u1, v1)
  ctx:image(tex, x, y, w, h, u0 / tex.width, v0 / tex.height, u1 / tex.width, v1 / tex.height)
end

-- Dibuja tu skin de frente (cara, torso, brazos y piernas) recortando la
-- plantilla 64x64 (o 64x32 antigua, donde se reutiliza el lado derecho).
local function drawDoll(ctx, cx, top, s)
  if not skinTex then return end
  local tex = skinTex
  local modern = tex.height >= 64
  skinRegion(ctx, tex, cx - 4 * s, top, 8 * s, 8 * s, 8, 8, 16, 16)              -- cara
  skinRegion(ctx, tex, cx - 4 * s, top + 8 * s, 8 * s, 12 * s, 20, 20, 28, 32)   -- torso
  skinRegion(ctx, tex, cx - 8 * s, top + 8 * s, 4 * s, 12 * s, 44, 20, 48, 32)   -- brazo derecho
  if modern then
    skinRegion(ctx, tex, cx + 4 * s, top + 8 * s, 4 * s, 12 * s, 36, 52, 40, 64) -- brazo izquierdo
  else
    skinRegion(ctx, tex, cx + 4 * s, top + 8 * s, 4 * s, 12 * s, 44, 20, 48, 32)
  end
  skinRegion(ctx, tex, cx - 4 * s, top + 20 * s, 4 * s, 12 * s, 4, 20, 8, 32)    -- pierna derecha
  if modern then
    skinRegion(ctx, tex, cx, top + 20 * s, 4 * s, 12 * s, 20, 52, 24, 64)        -- pierna izquierda
  else
    skinRegion(ctx, tex, cx, top + 20 * s, 4 * s, 12 * s, 4, 20, 8, 32)
  end
end

local nameField = nil
local skinCanvas = nil

local menu = ui.screen({
  title = "Nombre y skin",
  init = function(s)
    local real = realName()
    s:label({
      text = "Tu nombre real (el del servidor): " .. (real ~= "" and real or "(abre un mundo para verlo)"),
      centered = true,
    })
    s:label({ text = "Nombre visible (solo lo ves tu):", centered = true })
    nameField = s:textField({
      id = "nameField",
      value = settings.nombreVisible or "",
      hint = "Ej.: TuNombre",
      maxLength = 24,
    })
    skinCanvas = s:canvas({
      width = 96,
      height = 124,
      render = function(ctx)
        if skinTex and skinCanvas then drawDoll(ctx, skinCanvas.x + 48, skinCanvas.y + 6, 3.5) end
      end,
    })
    s:button({
      text = "Guardar nombre visible",
      onClick = function()
        local v = cleanName(nameField and nameField.value or settings.nombreVisible)
        settings.nombreVisible = v
        mod.save()
        ui.notify("Nombre visible", v == "" and "Se usara tu nombre real." or ("Ahora te veras como: " .. v))
      end,
    })
    s:button({
      text = "Elegir skin (PNG)...",
      onClick = function()
        local opened, err = files.open({ accept = "image/png", maxSize = 1048576 }, function(list)
          if not list or #list == 0 then return end
          local f = list[1]
          local tex = textures.fromData(f.data)
          if not tex then
            ui.notify("Skin", "No se pudo leer esa imagen PNG.")
            return
          end
          if tex.width ~= 64 or (tex.height ~= 32 and tex.height ~= 64) then
            textures.release(tex)
            ui.notify("Skin", "Formato no valido: usa una plantilla PNG de 64x32 o 64x64 (la tuya es "
              .. tostring(tex.width) .. "x" .. tostring(tex.height) .. ").")
            return
          end
          if skinTex then textures.release(skinTex) end
          skinTex = tex
          skinName = f.name or ""
          mod.log("Skin local cargada: " .. skinName)
          ui.notify("Skin", "Skin local cargada. En tercera persona la veras sobre tu nombre.")
          s:rebuild()
        end)
        if opened == false then
          ui.notify("Skin", "No se pudo abrir el selector: " .. tostring(err))
        end
      end,
    })
    s:label({
      text = skinTex and ("Skin local: " .. skinName) or "Sin skin local (solo se muestra el nombre)",
      centered = true,
    })
    s:button({ text = "Cerrar", onClick = function() s:close() end })
  end,
})

on("screen_init", function(screen)
  if screen.id ~= "title" and screen.id ~= "pause" then return end
  screen:button({
    text = "Nombre y skin",
    x = 4,
    y = 4,
    width = 120,
    tooltip = "Tu nombre visible y tu skin locales",
    onClick = function() ui.open(menu) end,
  })
end)

commands.register("nombre", function(args, raw)
  local v = cleanName(raw)
  settings.nombreVisible = v
  mod.save()
  chat.print(v == "" and "Nombre visible: tu nombre real." or ("Nombre visible: " .. v))
end, "Pone tu nombre visible local. Sin texto vuelve a tu nombre real.")

hud.add("nombre-skin", function(ctx)
  if not settings.mostrarEtiqueta then return end
  if not player.exists() then return end
  local x, y, z = player.pos()
  local sx, sy = camera.project(x, y + 2.1, z)
  if not sx or not sy then return end
  local name = visibleName()
  local w = ctx:textWidth(name)
  local h = ctx:fontHeight()
  ctx:rect(sx - w / 2 - 3, sy - h - 4, w + 6, h + 4, util.color(0, 0, 0, 110))
  ctx:text(name, sx - w / 2, sy - h - 2, "#FFFFFF")
  if skinTex then drawDoll(ctx, sx, sy - h - 38, 1) end
end)
