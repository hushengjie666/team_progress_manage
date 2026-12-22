import { useEffect, useRef } from "react";
import { AlarmClock, ArrowRight, ExternalLink, X } from "lucide-react";
import { modeLabel } from "../appTaskMetadata";
import { PetPortrait } from "../focusPet/PetPortrait";
import type { ReminderCardData } from "./model";
import "./reminder.css";

export type ReminderAction = "start" | "dismiss" | "open";

export function ReminderCard({ data, desktop = false, onAction }: {
  data: ReminderCardData; desktop?: boolean; onAction: (action: ReminderAction) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const celebration = data.mode === "focus";
  const title = celebration ? "专注完成" : modeLabel[data.mode] + "结束";
  const dance = celebration ? "celebrate" : "wake";
  const next = data.nextMode === "focus" ? "开始下一个番茄" : "立即开始" + modeLabel[data.nextMode];
  return <dialog ref={dialog} className={'reminder-dialog' + (desktop ? " standalone" : "")}
    aria-labelledby="timer-reminder-title"
    onKeyDown={event => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
    onCancel={event => { event.preventDefault(); onAction("dismiss"); }}
    onClick={event => { if (event.target === dialog.current) onAction("dismiss"); }}>
    <article className={'reminder-card ' + dance}>
      <button className="reminder-close" aria-label="关闭提醒" onClick={() => onAction("dismiss")}><X size={17}/></button>
      <div className="reminder-stage">
        <div className="reminder-halo" aria-hidden="true"/>
        {data.pet ? <PetPortrait animal={data.pet.species} wearing={data.pet.wearing} mood="happy" dance={dance}/>
          : <span className="reminder-clock" role="img" aria-label="跃动闹钟"><AlarmClock size={68}/></span>}
        <div aria-hidden="true" className="reminder-sparks">
          {(celebration ? ["♪", "✦", "♫", "✨"] : ["☀", "✦", "✧"]).map(symbol => <i key={symbol}>{symbol}</i>)}
        </div>
      </div>
      <p className="reminder-caption">{data.preview ? "提醒预览" : data.pet ? data.pet.name : "番茄计时"}</p>
      <h2 id="timer-reminder-title">{title}</h2>
      {data.task && <p className="reminder-task" title={data.task}>{celebration ? "刚刚完成" : "接下来"} · {data.task}</p>}
      <p className="reminder-detail">{data.preview && data.pet ? data.pet.name + "来陪你休息一下。" :
        celebration ? (data.progress ? "第 " + data.progress + " 个番茄已完成。" : "活动一下，给自己片刻休息。") : "休息好了，再专心一小会儿。"}
        {celebration && data.pet && !data.preview && " 每实际专注 1 分钟可获 1 枚金币。"}
      </p>
      <button className="reminder-start" autoFocus onClick={() => onAction("start")}>
        {data.preview ? "结束预览" : next}<ArrowRight size={16}/>
      </button>
      <div className="reminder-links">
        <button onClick={() => onAction("dismiss")}>知道了</button>
        {desktop && <button onClick={() => onAction("open")}><ExternalLink size={14}/>打开 TimeManage</button>}
      </div>
    </article>
  </dialog>;
}
