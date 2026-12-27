"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";

export type ShellOrganization = {
  id: string;
  slug: string;
  displayName: string;
  role: "ADMIN" | "OPERATOR" | "VIEWER";
  platformEntry?: boolean;
};

type Recent = { name:string; href:string; kind:string };
type ShellSession = {
  recent: Recent[];
  remember: (name:string,href:string)=>void;
  organizations: ShellOrganization[];
  profileName: string;
  platformAdmin: boolean;
  status: "idle" | "loading" | "ready" | "error";
  load: () => void;
  reset: () => void;
};

const ShellSessionContext = createContext<ShellSession | null>(null);

export function ShellSessionProvider({ children }: { children: React.ReactNode }) {
  const [organizations, setOrganizations] = useState<ShellOrganization[]>([]);
  const [profileName, setProfileName] = useState("");
  const [platformAdmin, setPlatformAdmin] = useState(false);
  const [status, setStatus] = useState<ShellSession["status"]>("loading");
  const [recent,setRecent] = useState<Recent[]>([]);
  const remember = useCallback((name:string,href:string) => {
    setRecent(previous => [{name,href,kind:"Recente"},...previous.filter(item=>item.href!==href)].slice(0,12));
  },[]);
  const loadedRef = useRef(false);
  const requestRef = useRef<Promise<void> | null>(null);
  const generationRef = useRef(0);

  const load = useCallback(() => {
    if (loadedRef.current || requestRef.current) return;
    setStatus("loading");
    const generation = generationRef.current;
    const request = Promise.all([
      apiFetch<ShellOrganization[]>("/api/v1/me/organizations"),
      apiFetch<{ name: string; platformRole?: "PLATFORM_ADMIN" }>("/api/v1/me"),
    ]).then(([available, profile]) => {
      if (generation !== generationRef.current) return;
      setOrganizations(available);
      setProfileName(profile.name);
      setPlatformAdmin(profile.platformRole === "PLATFORM_ADMIN");
      loadedRef.current = true;
      setStatus("ready");
    }).catch(() => {
      if (generation === generationRef.current) {
        loadedRef.current = false;
        setStatus("error");
      }
    }).finally(() => {
      if (requestRef.current === request) requestRef.current = null;
    });
    requestRef.current = request;
  }, []);

  const reset = useCallback(() => {
    generationRef.current += 1;
    loadedRef.current = false;
    requestRef.current = null;
    setRecent([]);
    setOrganizations([]);
    setProfileName("");
    setPlatformAdmin(false);
    setStatus("idle");
  }, []);

  const value = useMemo(() => ({ recent, remember, organizations, profileName, platformAdmin, status, load, reset }),
    [recent, remember, organizations, profileName, platformAdmin, status, load, reset]);

  return <ShellSessionContext.Provider value={value}>{children}</ShellSessionContext.Provider>;
}

export function useShellSession() {
  const session = useContext(ShellSessionContext);
  if (!session) throw new Error("ShellSessionProvider não configurado");
  return session;
}
