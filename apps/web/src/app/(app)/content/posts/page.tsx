import type { Metadata } from "next";
import { Suspense } from "react";
import { PostList } from "../post-list";

export const metadata: Metadata = { title: "Blog posts" };

export default function PostsPage() {
  return (
    <Suspense>
      <PostList />
    </Suspense>
  );
}
