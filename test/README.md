# Visual lab / Laboratorio visual (localhost only / solo en localhost)

A throw-away playground for trying palettes, piece drawings, CRT settings,
fonts and sizes live on top of the real game. It is **automatically enabled on
`localhost`** (`localhost`, `127.0.0.1`, `::1`) and **disabled everywhere else**,
and is not linked from the app.

Un banco de pruebas para probar paletas, dibujos de fichas, efecto CRT,
tipografías y tamaños sobre el juego real. Se **activa automáticamente en
`localhost`** (`localhost`, `127.0.0.1`, `::1`) y queda **desactivado en
cualquier otro host**; además no aparece enlazado en la app.

**To use it locally / Para usarlo en local**

1. `python3 -m http.server 8000` from the repo root.
2. Open <http://localhost:8000/test/>.

The lab only injects CSS and tweaks the DOM inside an iframe; it never modifies
the game's own files. Once you pick a look, bake it into `css/styles.css`.
