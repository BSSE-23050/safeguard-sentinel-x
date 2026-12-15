"""Lightweight TCP relay forwarding LAN interface IP:1883 -> 127.0.0.1:1883 (WSL2 Mosquitto)."""

import asyncio
import socket
import sys


async def pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        while True:
            data = await reader.read(8192)
            if not data:
                break
            writer.write(data)
            await writer.drain()
    except Exception:
        pass


async def handle_client(client_reader: asyncio.StreamReader, client_writer: asyncio.StreamWriter) -> None:
    sock = client_writer.get_extra_info("socket")
    if sock is not None:
        try:
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        except Exception:
            pass

    try:
        server_reader, server_writer = await asyncio.open_connection("127.0.0.1", 1883)
    except Exception:
        client_writer.close()
        return

    t1 = asyncio.create_task(pipe(client_reader, server_writer))
    t2 = asyncio.create_task(pipe(server_reader, client_writer))
    _, pending = await asyncio.wait({t1, t2}, return_when=asyncio.FIRST_COMPLETED)
    for task in pending:
        task.cancel()
    for w in (client_writer, server_writer):
        try:
            w.close()
        except Exception:
            pass


async def main() -> None:
    bind_ip = sys.argv[1] if len(sys.argv) > 1 else "192.168.103.238"
    server = await asyncio.start_server(handle_client, bind_ip, 1883)
    print(f"MQTT LAN TCP relay listening on {bind_ip}:1883 -> 127.0.0.1:1883", flush=True)
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
