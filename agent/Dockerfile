FROM golang:1.23-alpine AS build
WORKDIR /src
COPY go.mod ./
COPY . .
RUN CGO_ENABLED=0 go build -o /out/monitor-agent ./cmd/agent

FROM alpine:3.21
RUN adduser -D -H -u 10001 monitor
COPY --from=build /out/monitor-agent /usr/local/bin/monitor-agent
USER monitor
ENTRYPOINT ["monitor-agent"]
