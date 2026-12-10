# 🎰 Casino entre amigos

Web para llevar entre amigos el registro de las visitas al casino: cuánto metes al entrar,
con cuánto sales, y la web calcula ganancias/pérdidas y monta un **ranking** del grupo.

- Cuentas de usuario (usuario + contraseña).
- Cada uno apunta, edita y borra **solo sus** visitas; todos ven el ranking.
- Resumen personal: balance, % de visitas ganadas, mejor/peor visita, rentabilidad y gráfica.
- Ranking de los que más ganan y más pierden, récords y clasificación general, filtrable por periodo.

Es una web estática (HTML + JS) alojada en **GitHub Pages**, con **Supabase** (Postgres + login) como base de datos.

## Puesta en marcha (5 minutos, gratis)

1. Crea una cuenta en [supabase.com](https://supabase.com) y un proyecto nuevo.
2. En el proyecto: **SQL Editor → New query**, pega el contenido de
   [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**.
3. **Authentication → Sign In / Providers → Email**: desactiva **Confirm email**
   (los usuarios usan un nombre, no un email real) y guarda.
4. **Project Settings → API** (o *Data API* / *API Keys*): copia la **Project URL** y la clave
   **anon / publishable**, y pégalas en [`js/config.js`](js/config.js).
   ⚠️ Nunca pongas la clave `service_role` / `secret`.
5. Haz commit y push. GitHub Pages publica la web sola en unos segundos.

## Seguridad

La clave anon es pública por diseño. Lo que protege los datos son las políticas
**Row Level Security** de `schema.sql`: sin sesión no se ve nada, y cada usuario solo
puede modificar sus propias visitas.

## Desarrollo local

```bash
python -m http.server 8000
# abre http://localhost:8000
```
