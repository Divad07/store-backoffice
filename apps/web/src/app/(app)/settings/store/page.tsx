import { redirect } from "next/navigation";

/** Store details moved to Settings → General; old links and bookmarks still work. */
export default function StoreDetailsRedirect() {
  redirect("/settings");
}
