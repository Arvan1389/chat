const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 12 * 1024 * 1024 // ۱۲ مگابایت
});

// این خط بسیار حیاتی است: پوشه public را به عنوان منبع فایل‌های سایت معرفی می‌کند
app.use(express.static(path.join(__dirname, "public")));

// مسیر اصلی: وقتی کسی لینک را باز می‌کند، فایل index.html از پوشه public ارسال شود
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const rooms = new Map();

io.on("connection", (socket) => {
  let joinedRoom = null;

  socket.on("join-room", (data, callback) => {
    if (!data || typeof data !== "object") {
      callback?.({ ok: false, error: "اطلاعات ورود نامعتبر است." });
      return;
    }

    const roomId = String(data.roomId || "").trim();
    const password = String(data.password || "");

    if (!roomId || !password) {
      callback?.({ ok: false, error: "نام چت و کلمهٔ مشترک را وارد کن." });
      return;
    }

    let room = rooms.get(roomId);

    if (!room) {
      room = {
        password,
        members: new Set(),
        messages: []
      };
      rooms.set(roomId, room);
    } else if (room.password !== password) {
      callback?.({
        ok: false,
        error: "کلمهٔ مشترک با این نام چت هم‌خوانی ندارد."
      });
      return;
    }

    if (!room.members.has(socket.id) && room.members.size >= 2) {
      callback?.({ ok: false, error: "این چت در حال حاضر دو عضو دارد." });
      return;
    }

    if (joinedRoom && joinedRoom !== roomId) {
      leaveRoom(socket, joinedRoom);
    }

    joinedRoom = roomId;
    room.members.add(socket.id);
    socket.join(roomId);

    callback?.({
      ok: true,
      history: room.messages
    });

    socket.to(roomId).emit("notice", "یک نفر وارد چت شد.");
  });

  socket.on("send-message", (payload, callback) => {
    if (!joinedRoom) {
      callback?.({ ok: false, error: "ابتدا وارد چت شو." });
      return;
    }

    const room = rooms.get(joinedRoom);
    if (!room || !room.members.has(socket.id)) {
      callback?.({ ok: false, error: "اتاق چت پیدا نشد." });
      return;
    }

    if (!payload || typeof payload !== "object") {
      callback?.({ ok: false, error: "پیام نامعتبر است." });
      return;
    }

    const type = payload.type;
    const content = payload.content;

    if (!["text", "image", "video"].includes(type) || typeof content !== "string") {
      callback?.({ ok: false, error: "نوع پیام نامعتبر است." });
      return;
    }

    const message = {
      type,
      content,
      fileName: String(payload.fileName || "").slice(0, 255),
      sender: socket.id,
      time: new Date().toISOString()
    };

    room.messages.push(message);
    io.to(joinedRoom).emit("new-message", message);
    callback?.({ ok: true });
  });

  socket.on("leave-room", (callback) => {
    if (joinedRoom) {
      const oldRoom = joinedRoom;
      joinedRoom = null;
      leaveRoom(socket, oldRoom);
    }
    callback?.({ ok: true });
  });

  socket.on("disconnect", () => {
    if (joinedRoom) {
      const oldRoom = joinedRoom;
      joinedRoom = null;
      leaveRoom(socket, oldRoom);
    }
  });
});

function leaveRoom(socket, roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  room.members.delete(socket.id);
  socket.leave(roomId);
  if (room.members.size === 0) {
    rooms.delete(roomId);
  } else {
    socket.to(roomId).emit("notice", "طرف مقابل از چت خارج شد.");
  }
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server is running on port ${PORT}`);
});
