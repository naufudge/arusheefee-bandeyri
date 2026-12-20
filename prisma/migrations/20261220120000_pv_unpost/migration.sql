-- A posted PV can be unposted back to Approved (pv:post), recorded on its
-- timeline with an optional reason.

-- AlterEnum
ALTER TYPE "ApprovalEventKind" ADD VALUE 'UNPOSTED';
