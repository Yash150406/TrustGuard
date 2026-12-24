"use client";

import { switchOrg } from "./shell-actions";

type Org = { orgId: string; name: string; role: string };

export function OrgSwitcher({ orgs, current }: { orgs: Org[]; current: string }) {
  if (orgs.length < 2) {
    return <span className="max-w-48 truncate text-muted max-sm:max-w-full max-sm:justify-self-end">{orgs[0]?.name}</span>;
  }
  return (
    <form action={switchOrg} className="min-w-0 max-sm:max-w-full max-sm:justify-self-end">
      <label className="sr-only" htmlFor="org-switch">
        Org
      </label>
      <select
        id="org-switch"
        name="orgId"
        defaultValue={current}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="field w-full max-w-48 truncate max-sm:px-2"
      >
        {orgs.map((o) => (
          <option key={o.orgId} value={o.orgId}>
            {o.name}
          </option>
        ))}
      </select>
    </form>
  );
}
