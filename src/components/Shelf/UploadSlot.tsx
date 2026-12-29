import { Plus } from 'lucide-react';

export function UploadSlot({ onUpload }: { onUpload: () => void }) {
  return (
    <button className="btn btn-brass" onClick={onUpload}>
      <Plus size={16} />上架第一本书
    </button>
  );
}
