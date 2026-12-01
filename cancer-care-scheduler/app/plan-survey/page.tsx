"use client";
import Link from "next/link";
import { canEditPatients } from "@/lib/perm";
import { useStore } from "@/lib/store";

/** 치료정보 구조 설문은 종료했습니다(표기 기준은 '치료정보 표기 확인'에서 확정). 이전 화면은 git 이력에 남아 있습니다. */
export default function PlanSurveyClosed() {
  const { me } = useStore();
  return <div className="card"><h2>치료정보 구조 설문은 종료되었습니다</h2>
    <p className="hint">표기 기준은 치료정보 표기 확인 화면에서 정리하고 있습니다.</p>
    {canEditPatients(me) && <p><Link className="btn" href="/plan-dev">치료정보 표기 확인으로 이동</Link></p>}</div>;
}
