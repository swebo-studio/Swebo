import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { ils, logChange } from "@/lib/changeLog";
import { productBadgeInput } from "@/lib/promotionBadges";
import { preorderInput } from "@/lib/preorder";

export async function GET(req: NextRequest) {
  // ?withStock=1 adds each colour's sizes, for the admin's order editor
  const withStock = req.nextUrl.searchParams.get("withStock") === "1";
  const products = await prisma.product.findMany({
    orderBy: { createdAt: "desc" },
    include: withStock
      ? { categories: true, colors: { orderBy: { sortOrder: "asc" }, include: { sizes: { orderBy: { sortOrder: "asc" } }, images: { orderBy: { sortOrder: "asc" } } } } }
      : { categories: true },
  });
  return Response.json(products);
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const categoryIds: string[] = body.categoryIds ?? (body.categoryId ? [body.categoryId] : []);
  const preorder = preorderInput(body);
  if (!preorder.ok) return Response.json({ error: preorder.error }, { status: 400 });
  const product = await prisma.product.create({
    data: {
      nameHe: body.nameHe,
      ...preorder.data,
      descriptionHe: body.descriptionHe ?? "",
      detailsHe: body.detailsHe ?? "",
      price: body.price ?? 150,
      comparePrice: body.comparePrice ?? null,
      stock: body.stock ?? 0,
      image: body.image ?? "",
      active: body.active ?? true,
      ...productBadgeInput(body),
      categories: categoryIds.length ? { connect: categoryIds.map((id) => ({ id })) } : undefined,
    },
    include: { categories: true },
  });
  await logChange("product", `מוצר חדש: ${product.nameHe} (${ils(product.price)})${product.active ? "" : " — עדיין מוסתר"}`);
  return Response.json(product, { status: 201 });
}
