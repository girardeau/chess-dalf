FROM dunglas/frankenphp:1-php8.3
COPY Caddyfile /etc/caddy/Caddyfile
COPY . /app
CMD ["frankenphp", "run", "--config", "/etc/caddy/Caddyfile"]
