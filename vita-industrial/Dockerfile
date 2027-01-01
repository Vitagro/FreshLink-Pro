FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -mod=mod -trimpath -o /out/vita ./cmd/vita && CGO_ENABLED=0 go build -mod=mod -trimpath -o /out/plc-sim ./cmd/plc-sim && CGO_ENABLED=0 go build -mod=mod -trimpath -o /out/load ./cmd/load
FROM alpine:3.22
RUN addgroup -S vita && adduser -S -G vita vita && mkdir /data && chown vita:vita /data
COPY --from=build /out/ /usr/local/bin/
USER vita
ENTRYPOINT ["/usr/local/bin/vita"]
