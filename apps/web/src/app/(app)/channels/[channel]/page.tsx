import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SALES_CHANNELS } from "@/lib/catalog";
import { ProductList } from "../../catalog/product-list";

type Props = { params: Promise<{ channel: string }> };
const find = async ({ params }: Props) => {
  const { channel } = await params;
  return SALES_CHANNELS.find((c) => c.href === `/channels/${channel}`);
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await find(props))?.label };
}

export default async function ChannelPage(props: Props) {
  const channel = await find(props);
  if (!channel) notFound();
  return (
    <Suspense>
      <ProductList key={channel.id} channel={channel.id} />
    </Suspense>
  );
}
