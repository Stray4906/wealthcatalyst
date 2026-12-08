import { createFileRoute } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/app-shell";
import { RecordTable, type Field } from "@/components/record-table";
import { useSnapshot } from "@/lib/queries";
import type { Customer, Supplier } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/contacts")({
  head: () => ({
    meta: [
      { title: "Customers & suppliers — Wealth Catalyst" },
      {
        name: "description",
        content:
          "Manage the customers who owe you and the suppliers you pay, with terms and contact details.",
      },
      { property: "og:title", content: "Customers & suppliers — Wealth Catalyst" },
      {
        property: "og:description",
        content: "Your receivables and payables relationships in one place.",
      },
    ],
  }),
  component: ContactsPage,
});

const customerFields: Field[] = [
  { name: "name", label: "Name", type: "text", required: true },
  { name: "company", label: "Company", type: "text" },
  { name: "email", label: "Email", type: "text", email: true },
  { name: "phone", label: "Phone", type: "text" },
  { name: "gstin", label: "GSTIN", type: "text" },
  { name: "payment_terms_days", label: "Payment terms (days)", type: "number", min: 0 },
];

const supplierFields: Field[] = [
  { name: "name", label: "Name", type: "text", required: true },
  { name: "category", label: "Category", type: "text" },
  { name: "email", label: "Email", type: "text", email: true },
  { name: "phone", label: "Phone", type: "text" },
];

function ContactsPage() {
  const { data: snapshot, isLoading } = useSnapshot();

  return (
    <div>
      <PageHeader
        title="Customers & suppliers"
        description={`${snapshot?.customers.length ?? 0} customers · ${snapshot?.suppliers.length ?? 0} suppliers feeding your receivables and payables analysis.`}
      />
      <Tabs defaultValue="customers">
        <TabsList>
          <TabsTrigger value="customers">Customers</TabsTrigger>
          <TabsTrigger value="suppliers">Suppliers</TabsTrigger>
        </TabsList>
        <TabsContent value="customers" className="mt-5">
          <RecordTable<Customer & { id: string }>
            table="customers"
            fields={customerFields}
            rows={(snapshot?.customers ?? []) as (Customer & { id: string })[]}
            loading={isLoading}
            defaults={{ payment_terms_days: 30 }}
            searchKeys={["name", "company"]}
            addLabel="Add customer"
            emptyTitle="No customers yet"
            emptyDescription="Add customers to unlock per-customer payment delay predictions."
            columns={[
              { key: "name", header: "Name", sortValue: (r) => r.name, render: (r) => r.name },
              {
                key: "company",
                header: "Company",
                sortValue: (r) => r.company ?? "",
                render: (r) => r.company ?? "—",
              },
              {
                key: "email",
                header: "Email",
                sortValue: (r) => r.email ?? "",
                render: (r) => r.email ?? "—",
              },
              { key: "phone", header: "Phone", render: (r) => r.phone ?? "—" },
              {
                key: "terms",
                header: "Terms",
                sortValue: (r) => Number(r.payment_terms_days ?? 30),
                render: (r) => `${r.payment_terms_days ?? 30} days`,
              },
            ]}
          />
        </TabsContent>
        <TabsContent value="suppliers" className="mt-5">
          <RecordTable<Supplier & { id: string }>
            table="suppliers"
            fields={supplierFields}
            rows={(snapshot?.suppliers ?? []) as (Supplier & { id: string })[]}
            loading={isLoading}
            searchKeys={["name", "category"]}
            categoryKey="category"
            categoryLabel="Category"
            addLabel="Add supplier"
            emptyTitle="No suppliers yet"
            emptyDescription="Add suppliers to attribute expenses and spot duplicate payments."
            columns={[
              { key: "name", header: "Name", sortValue: (r) => r.name, render: (r) => r.name },
              {
                key: "category",
                header: "Category",
                sortValue: (r) => r.category ?? "",
                render: (r) => r.category ?? "—",
              },
              {
                key: "email",
                header: "Email",
                sortValue: (r) => r.email ?? "",
                render: (r) => r.email ?? "—",
              },
              { key: "phone", header: "Phone", render: (r) => r.phone ?? "—" },
            ]}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
