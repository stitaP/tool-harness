#!/usr/bin/env python3
"""Run a command in a pseudo-terminal and relay it over pipes (no native Node modules needed).
stdin -> terminal input, terminal output -> stdout, fd 3 carries resize lines "cols rows\n".
Usage: pty-bridge.py COLS ROWS CMD [ARGS...]"""
import fcntl, os, pty, select, signal, struct, sys, termios

cols, rows, cmd = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3:]
pid, fd = pty.fork()
if pid == 0:
    os.execvp(cmd[0], cmd)

def resize(c, r):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))

resize(cols, rows)
ctl, buf, inputs = 3, b"", [0, 3, fd]
try:
    while True:
        ready, _, _ = select.select(inputs, [], [])
        if fd in ready:
            try:
                data = os.read(fd, 65536)
            except OSError:
                break
            if not data:
                break
            os.write(1, data)
        if 0 in ready:
            data = os.read(0, 65536)
            if not data:
                break
            os.write(fd, data)
        if ctl in ready:
            data = os.read(ctl, 1024)
            if not data:
                inputs.remove(ctl)
                continue
            buf += data
            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                try:
                    c, r = map(int, line.split())
                    resize(max(c, 10), max(r, 4))
                except ValueError:
                    pass
finally:
    try:
        os.kill(pid, signal.SIGHUP)  # tmux attach: detaches; the session keeps running
    except ProcessLookupError:
        pass
