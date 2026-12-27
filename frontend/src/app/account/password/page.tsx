import { AppShell } from "@/components/app-shell";
import { PasswordChangeForm } from "@/components/password-change-form";

export const metadata = { title: "Change password" };

export default function PersonalPasswordPage() {
  return <AppShell><header className="page-header"><h1>Change my password</h1></header>
    <section className="settings-workspace-panel personal-password"><PasswordChangeForm/></section></AppShell>;
}
