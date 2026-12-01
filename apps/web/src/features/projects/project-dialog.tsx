'use client';
import { Form, Input, Modal } from 'antd';
import type { ProjectInput } from '@storyforge/ai/schemas';
export function ProjectDialog({
  mode,
  initialValues,
  saving,
  onCancel,
  onSave,
}: {
  mode: 'create' | 'edit';
  initialValues: ProjectInput;
  saving: boolean;
  onCancel: () => void;
  onSave: (values: ProjectInput) => void;
}) {
  const [form] = Form.useForm<ProjectInput>();
  return (
    <Modal
      title={mode === 'edit' ? '修改作品信息' : '创建作品'}
      open
      onCancel={onCancel}
      onOk={() => form.submit()}
      confirmLoading={saving}
      cancelButtonProps={{ disabled: saving }}
      okText="保存作品"
      cancelText="取消"
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={initialValues}
        onFinish={onSave}
      >
        <Form.Item
          name="title"
          label="作品标题"
          rules={[
            { required: true, whitespace: true, message: '请输入作品标题' },
            { max: 100 },
          ]}
        >
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item name="description" label="作品描述" rules={[{ max: 1000 }]}>
          <Input.TextArea rows={4} maxLength={1000} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
