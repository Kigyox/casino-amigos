# 🎰 Ranking Casino

Web para llevar entre amigos el registro de las visitas al casino: cuánto metes al entrar,
con cuánto sales, y la web calcula ganancias/pérdidas y monta **rankings** por grupo y entre grupos.

- Cuentas de usuario (usuario + contraseña).
- Cada uno apunta, edita y borra **solo sus** visitas.
- **Grupos**: crea un grupo, pasa el código (o el enlace de invitación) y tus amigos se unen.
  Un usuario puede estar en varios grupos.
- **Ranking del grupo**: quién gana y quién pierde más, récords, clasificación y actividad.
- **Ranking entre grupos**: qué grupo lleva mejor balance (total y media por cabeza).
- Resumen personal: balance, % de visitas ganadas, mejor/peor visita, rentabilidad y gráfica.
- Todo filtrable por periodo (todo, este año, este mes, últimos 30 días).

Es una web estática (HTML + JS) alojada en **GitHub Pages**, con **Supabase** (Postgres + login) como base de datos.

## Puesta en marcha (5 minutos, gratis)

1. Crea una cuenta en [supabase.com](https://supabase.com) y un proyecto nuevo.
2. En el proyecto: **SQL Editor → New query**, pega [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**.
3. Otra query nueva con [`supabase/grupos.sql`](supabase/grupos.sql) → **Run**.
4. **Authentication → Sign In / Providers → Email**: desactiva **Confirm email** y guarda.
5. **Project Settings → Data API / API Keys**: copia la **Project URL** y la clave
   **anon / publishable** a [`js/config.js`](js/config.js). ⚠️ Nunca la `service_role` / `secret`.
6. Commit y push: GitHub Pages publica la web sola.

## Privacidad y seguridad

Lo que protege los datos son las políticas **Row Level Security**:

- Sin sesión no se ve nada.
- Cada uno ve sus visitas y las de quienes comparten **algún grupo** con él.
- El ranking entre grupos solo expone nombre del grupo y totales, nunca los códigos ni las visitas.
- Solo puedes modificar tus propias visitas; unirte a un grupo requiere su código.

## Desarrollo local

```bash
python -m http.server 8000
# abre http://localhost:8000
```
