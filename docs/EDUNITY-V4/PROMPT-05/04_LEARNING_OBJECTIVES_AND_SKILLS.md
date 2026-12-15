# 04. Mục tiêu kiến thức và kỹ năng

| Cấp | Định danh |
| --- | --- |
| Môn học | `Subject._id`, `Subject.learningSkills[]._id`. Admin thêm kỹ năng trong màn đề cương và tái dùng ID cho các khóa cùng môn. |
| Khóa học và lớp | `Course._id`, `Class._id`, cùng `syllabusVersionId` cố định của lớp. |
| Chương và chuyên đề | Tên chương phục vụ trình bày. `CurriculumUnit._id` định danh chuyên đề của phiên bản. |
| Mục tiêu | `CurriculumUnit.objectives[]._id`. Khi sửa nhãn bằng cùng ID hoặc nhân bản phiên bản, ID được giữ. Mục tiêu mới được cấp ID mới. |
| Buổi học | `Session._id` kết hợp `Session.classId`. `publishedLearning.curriculumUnitId` liên kết nội dung công bố với chuyên đề. |

Kỹ năng của môn có ID ObjectId. Mỗi chuyên đề ghi `skillId` và nhãn tại thời điểm biên tập. Backend đối chiếu kỹ năng với môn của khóa học. Tên kỹ năng chỉ dùng hiển thị. `learningObjectives` cũ vẫn đọc được dưới dạng mô tả tổng quát. Các chỉ số tích lũy sau này có thể dùng `skillId` và ID mục tiêu trong phạm vi lớp, phiên bản và môn.
