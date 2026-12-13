# Chat media — voice everywhere, photos in ticket chats (short design)

**Why:** spare-ticket owners need to send the ticket QR; many people prefer
speaking to typing.

**Decided with Sree:** photos only in spare-tickets chats; voice messages in
every chat (1:1 and plan groups).

**Approaches:** (1) private bucket + signed links + server-checked send RPCs
(chosen); (2) public bucket with random names — anyone with a link could open
a private ticket or voice note; rejected. (3) base64 in the message row —
bloats every chat query; rejected.

**Design:** files at `dm|group/<chat>/<sender>/<send key>.(m4a|jpg)` in the
private `chat_media` bucket; storage policies allow upload only by a member
who can message now (photos only in ticket chats, groups voice only), reads by
members only. `send_direct_media` / `send_plan_group_media` check the path,
the uploaded file and limits (voice ≤ 2 min, 20 photos per sender per chat),
store a text label body so lists, notifications and reports keep working.
Deleting or moderating a message queues the file for removal. Client: mic
replaces send when the box is empty (tap to record, bin or send, auto-stop at
2:00), paperclip in ticket chats (gallery or camera, shrunk to 1600 px),
inline player and full-screen photo viewer, sends go through the existing
outbox (show at once, retry with the same key and path).

**Calls made by the builder:** tap-to-record instead of hold-to-record
(easier and accessible); 64 kbps mono AAC; no voice on web preview.
