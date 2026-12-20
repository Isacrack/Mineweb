-- Espanol (pack de idioma) para Zeus 26.2/26.3.
--
-- El cliente zeus oficial solo trae los idiomas en_us y zh_cn, asi que el
-- espanol ni siquiera aparece en Options -> Language. Este paquete deja los
-- archivos es_es.json en assets/<namespace>/lang/, que Zeus carga como un
-- resource pack: con el mod activado (y la pagina recargada) el juego
-- ofrece "Espanol (Espana)" y usa esas traducciones.
--
-- Este Lua solo avisa por chat y registra /espanol con las instrucciones;
-- el idioma en si viene de los archivos del paquete, no de este codigo.

local AVISO = "Mod Espanol activo: abre Options -> Language y elige 'Espanol (Espana)'. Si no aparece, recarga la pagina (F5) con el mod activado."

chat.print("Mod Espanol cargado: pack de idioma es_es (minecraft + eagler + iris).")
chat.print(AVISO)

commands.register("espanol", function()
  chat.print(AVISO)
  chat.print("Las claves muy nuevas de la 26.2 que no esten en el es_es de Mojang se veran en ingles (respaldo automatico del juego).")
end)
