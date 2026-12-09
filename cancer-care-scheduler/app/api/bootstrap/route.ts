import { route } from "@/lib/server/auth";
import { q } from "@/lib/server/db";
import { cached, verOf } from "@/lib/server/cache";
import { mItem, mPatient, mRoom, mSickroom } from "@/lib/server/map";

export const dynamic = "force-dynamic";
export const GET = route(async (req, _c, me) => {
  const v = verOf(new URL(req.url));
  const [rooms, items, patients, sick] = await cached(v && `boot|${v}`, () => Promise.all([
    q("SELECT * FROM rooms ORDER BY sort"), q("SELECT * FROM items ORDER BY sort"),
    q("SELECT * FROM patients ORDER BY name"), q("SELECT * FROM sickrooms ORDER BY room_no"),
  ]));
  return { me, rooms: rooms.map(mRoom), items: items.map(mItem), sickrooms: me.role === "therapist" ? [] : sick.map(mSickroom), patients: patients.map((p) => mPatient(p, me.role === "admin" || me.role === "manager")) };
}, { allowMustChange: true });
