MUFTI'S BITE SHAWARMA - how to put it online

1. FIRST ADMIN (once)
   supabase.com > project muftis-bite-shawarma > Authentication > Users > Add user
   (tick Auto Confirm User). Then open SQL Editor and run, with that email:

   update public.profiles set role='admin', is_active=true
   where id=(select id from auth.users where email='OWNER@EMAIL.COM');

2. UPLOAD
   Upload index.html, app.js, style.css and config.js together into one folder
   on your host (cPanel: public_html). On Netlify, drag the unzipped folder in.

3. Sign in, then add products, employees and staff logins.
