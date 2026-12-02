# Сървърът за аптеките в контейнер (Railway и подобни). Базата е в /pb/pb_data – там се закача постоянен диск (volume).
FROM alpine:3.20
ARG PB_VERSION=0.40.6
RUN apk add --no-cache ca-certificates unzip wget \
 && wget -q "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip" -O /tmp/pb.zip \
 && unzip -q /tmp/pb.zip pocketbase -d /pb && rm /tmp/pb.zip
COPY pb_hooks /pb/pb_hooks
COPY pb_migrations /pb/pb_migrations
COPY pb_public /pb/pb_public
COPY deploy/start.sh /pb/start.sh
EXPOSE 8090
CMD ["/bin/sh", "/pb/start.sh"]
