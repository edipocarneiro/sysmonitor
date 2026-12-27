import { AppShell } from "@/components/app-shell";
import { PasswordChangeForm } from "@/components/password-change-form";

export const metadata = { title: "Alterar senha" };

export default function PersonalPasswordPage() {
  return <AppShell><header className="page-header"><h1>Alterar minha senha</h1></header>
    <section className="settings-workspace-panel personal-password"><PasswordChangeForm/></section></AppShell>;
}
