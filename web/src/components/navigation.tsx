import { Link } from "@tanstack/react-router";
import { Bookmark, CalendarDays, Compass, ListChecks, Trophy, type LucideIcon } from "lucide-react";

interface NavigationItem {
  label: string;
  icon: LucideIcon;
  link: React.ReactElement;
  isActive: (pathname: string) => boolean;
}

/** 侧栏与移动端底部标签栏共用的主导航。 */
export const NAVIGATION_ITEMS: NavigationItem[] = [
  {
    label: "每日放送",
    icon: CalendarDays,
    link: <Link to="/" />,
    isActive: (pathname) => pathname === "/" || pathname.startsWith("/schedule/"),
  },
  {
    label: "发现",
    icon: Compass,
    link: (
      <Link to="/discover/$type" params={{ type: "anime" }} search={{ tab: "subjects", page: 1 }} />
    ),
    isActive: (pathname) => pathname.startsWith("/discover"),
  },
  {
    label: "排行榜",
    icon: Trophy,
    link: <Link to="/rankings" />,
    isActive: (pathname) => pathname.startsWith("/rankings"),
  },
  {
    label: "收藏",
    icon: Bookmark,
    link: <Link to="/collections" />,
    isActive: (pathname) => pathname === "/collections",
  },
  {
    label: "进度",
    icon: ListChecks,
    link: <Link to="/progress" search={{ stage: "in_progress" }} />,
    isActive: (pathname) => pathname === "/progress",
  },
];
