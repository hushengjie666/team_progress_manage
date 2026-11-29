import { useId } from "react";
import type { Food } from "./catalog";
import type { Mood } from "./PetPortrait";

export function FoodArt({ food }: { food: Food }) {
  return <svg aria-hidden="true" viewBox="0 0 72 55" className="pet-food-art">
    <ellipse cx="36" cy="47" rx="25" ry="4" fill="#bf9167" opacity=".22"/>
    <g stroke="#805838" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      {food === "berry" && <><path fill="#c18c51" d="M10 36q-4-13 13-17 20-4 24 9 5 11-12 16-20 5-25-8Z"/>
        <path fill="#f2c780" d="M25 28Q19 15 33 9q17-7 25 5 9 13-4 22-19 10-29-8Z"/>
        <g fill="#a14d58"><circle cx="34" cy="19" r="3"/><circle cx="48" cy="14" r="2.5"/><circle cx="48" cy="29" r="3.5"/><circle cx="21" cy="32" r="2.5"/></g>
        <path stroke="#fff0b8" d="m31 26 3 2m18-7 2-1m-32 18 3 1"/></>}
      {food === "bun" && <><path fill="#fff2c6" d="m10 38 26 9 27-9-25-9Z"/>
        <path fill="#f2b76b" d="M13 35q0-10 12-20 5-6 10-5 8-5 13 4 13 8 12 21-2 9-24 9-19 0-23-9Z"/>
        <path fill="none" stroke="#c68a4c" d="M33 14q-12 10-12 19m16-19q-4 7-4 13m8-12q12 9 12 17"/>
        <path fill="#7f9a54" d="M35 12q-9-1-8-8 8 0 10 7 2-8 9-9 3 7-11 10Z"/></>}
      {food === "soup" && <><path fill="#84abb0" d="M8 25h56q-3 21-28 21T8 25Z"/>
        <ellipse fill="#f6ce7d" cx="36" cy="25" rx="28" ry="8"/><path fill="#dd8c55" d="m20 23 8-4 5 5-8 3Z"/>
        <path fill="#7e9b50" d="m36 25 7-7 4 7-6 3Z"/><path fill="#c9966d" d="m48 23 9-15 4 2-8 15Z"/>
        <path fill="none" stroke="#b88d68" d="M23 15q-5-4 1-8m11 7q6-5 1-11"/></>}
      {food === "feast" && <><ellipse fill="#d3ded1" cx="36" cy="37" rx="31" ry="10"/><ellipse fill="#fff4d0" cx="36" cy="35" rx="26" ry="7"/>
        <path fill="#8da158" d="M12 34q-3-9 5-8-2-9 7-7l8 12-8 7Z"/><path fill="#c78246" d="M22 31q1-14 16-17 15-2 17 10 3 12-13 15-14 3-20-8Z"/>
        <path fill="#fff2d4" d="m47 20 7-9q-2-5 2-6 5-1 5 3 5-1 5 3t-7 4l-6 9Z"/>
        <path fill="none" stroke="#f8be78" d="m30 23 5 5m2-10 6 6"/><g fill="#d96e4e"><circle cx="18" cy="36" r="4"/><circle cx="53" cy="34" r="4"/></g></>}
    </g>
  </svg>;
}

export function RoomArt({ mood }: { mood: Mood }) {
  const id = useId().replace(/:/g, "");
  const sky = mood === "crisis" ? "#eab0a1" : mood === "hungry" ? "#b5c5be" : mood === "focus" ? "#f6c689" : "#b6ddda";
  return <svg className="pet-room-art" aria-hidden="true">
    <defs>
      <pattern id={id} width="24" height="24" patternUnits="userSpaceOnUse">
        <path d="m6 8 2-3 2 3-2 3Z" fill="#bba577" opacity=".3"/>
      </pattern>
      <linearGradient id={id + "wall"} x2="0" y2="1">
        <stop stopColor="#fff0cb"/><stop offset="1" stopColor="#e8d7aa"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill={'url(#' + id + 'wall)'}/>
    <rect width="100%" height="71%" fill={'url(#' + id + ')'}/>
    <svg y="70%" width="100%" height="30%" viewBox="0 0 400 80" preserveAspectRatio="none">
      <rect width="400" height="80" fill="#d6ac80"/>
      <path d="M0 6h400M0 26h400M0 58h400M85 0 22 80m138-80-28 80m113-80 27 80m52-80 67 80" stroke="#b88a63" fill="none"/>
      <path d="M0 2h400" stroke="#916e51" strokeWidth="4"/>
    </svg>
    <svg x="5%" y="17%" width="36%" height="40%" viewBox="0 0 112 100">
      <g stroke="#926844" strokeWidth="3">
        <rect x="8" y="4" width="96" height="84" rx="22" fill="#dfaf76"/>
        <rect x="14" y="10" width="84" height="72" rx="17" fill={sky}/>
      </g>
      <circle cx="36" cy="31" r="11" fill="#fff2b3"/>
      <path fill="#fff9dd" d="M61 32q1-6 7-5 4-9 12-3 6 0 7 8Z"/>
      <path fill="#99ba93" d="M15 62q20-22 44-7 22-17 38-8v18q0 15-17 16H31q-16 0-16-16Z"/>
      <path stroke="#b68454" strokeWidth="4" d="M55 11v70M15 47h82"/>
      <rect x="2" y="86" width="108" height="8" rx="3" fill="#a37a54"/>
    </svg>
    <line x1="72%" x2="72%" y1="0" y2="11%" stroke="#8d7355" strokeWidth="2"/>
    <svg x="61%" y="10%" width="22%" height="16%" viewBox="0 0 64 46" preserveAspectRatio="xMidYMin meet">
      <path fill="#fdedaa" d="M21 31h22q-4 17-15 9Z"/>
      <path fill={mood === "focus" ? "#edb456" : "#98ab83"} stroke="#727d61" strokeWidth="2"
        d="M3 32q5-24 26-27h6q21 3 26 27Z"/>
      <ellipse cx="32" cy="32" rx="29" ry="4" fill="#ffe1a2" stroke="#a28c64"/>
    </svg>
    <svg x="76%" y="43%" width="20%" height="33%" viewBox="0 0 62 94" preserveAspectRatio="xMidYMax meet">
      <path d="M30 67q-1-29 6-48m-5 30L15 34m17 5 18-18" fill="none" stroke="#657c50" strokeWidth="3"/>
      <g fill="#789868" stroke="#647e59">
        <ellipse cx="15" cy="32" rx="8" ry="15" transform="rotate(-36 15 32)"/>
        <ellipse cx="48" cy="21" rx="8" ry="15" transform="rotate(32 48 21)"/>
        <ellipse cx="33" cy="17" rx="7" ry="15" transform="rotate(-10 33 17)"/>
      </g>
      <path fill="#cb9274" stroke="#99694e" strokeWidth="2" d="M10 61h41l-6 28q-15 6-29-1Z"/>
      <rect x="8" y="58" width="45" height="9" rx="3" fill="#e0a584"/>
    </svg>
    <ellipse cx="50%" cy="87%" rx="32%" ry="7%" fill="#aa835e" opacity=".45"/>
    <ellipse cx="50%" cy="86%" rx="32%" ry="7%" fill="#91ab91" stroke="#718e74"/>
    <ellipse cx="50%" cy="86%" rx="29%" ry="5.4%" fill="none" stroke="#e4dfba" strokeDasharray="4 3"/>
  </svg>;
}
