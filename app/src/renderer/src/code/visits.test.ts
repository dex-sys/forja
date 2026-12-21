import { describe, expect, it } from 'vitest';
import type { TreeNode } from '@shared/protocol';
import { memberVisit } from './visits';

const node = (id: string, kind: TreeNode['kind'], name: string): TreeNode => ({
  id,
  kind,
  name,
  hasChildren: false,
});

describe('memberVisit', () => {
  it('opens a member of the tree in its class, at its declaration (S2-20)', () => {
    expect(memberVisit(node('Lcom/a/B;->run()V', 'method', 'run'))).toEqual({
      node: { id: 'Lcom/a/B;', kind: 'class', name: 'B', hasChildren: false },
      target: { nodeId: 'Lcom/a/B;->run()V', classId: 'Lcom/a/B;', name: 'run' },
    });
    expect(memberVisit(node('Lcom/a/B;->MAX:I', 'constant', 'MAX'))?.node.id).toBe('Lcom/a/B;');
  });
  it('leaves classes and files as they are, even a file with -> in its path (S2-10)', () => {
    expect(memberVisit(node('Lcom/a/B;', 'class', 'B'))).toBeNull();
    expect(memberVisit(node('res:assets/a->b.txt', 'file', 'a->b.txt'))).toBeNull();
  });
});
