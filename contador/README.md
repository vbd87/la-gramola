# Contador de partidas

Servicio de Cloudflare que suma partidas de La Gramola por ciudad y día. Solo guarda cuatro cosas: día, ciudad, región con país y número de partidas. No guarda ni lee la IP, ni nombres de equipo, ni identificadores, ni usa cookies, y tiene los registros apagados.

También lee las listas y discos públicos de Spotify que se eligen o se pegan en el juego, porque un navegador no puede hacerlo por su cuenta. De eso no guarda nada.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/vbd87/la-gramola/tree/main/contador)
