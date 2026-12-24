-- CreateTable
CREATE TABLE "AdminTask" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "amount" DOUBLE PRECISION,
    "orderId" TEXT,
    "exchangeId" TEXT,
    "href" TEXT,
    "doneAt" TIMESTAMP(3),
    "doneBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdminTask_doneAt_idx" ON "AdminTask"("doneAt");

-- CreateIndex
CREATE INDEX "AdminTask_key_idx" ON "AdminTask"("key");

