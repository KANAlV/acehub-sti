"use client";
import TeachersManagement from "@/components/teachers/TeachersManagement";
import { TabItem, Tabs } from "flowbite-react";
import { useEffect, useState } from "react";
import { HiDocumentCheck, HiUsers } from "react-icons/hi2";
import TeacherAQs from "@/components/teachers/TeacherAQs";

export default function TeachersPage() {
  const [activeTabKey, setActiveTabKey] = useState("teachers management");

  const availableMainTabs = ["teachers management", "academic qualifications"];

  useEffect(() => {
    document.title = "AceHub | Teachers";
  }, []);

  return (
    <div className={"m-8"}>
      <h1 className={"text-xl font-bold"}>Teachers</h1>

      <Tabs
        variant={"underline"}
        onActiveTabChange={(index) => {
          if (availableMainTabs[index]) {
            setActiveTabKey(availableMainTabs[index]);
          }
        }}
      >
        <TabItem
          title={"Teachers Management"}
          active={activeTabKey === "teachers management"}
          icon={HiUsers}
        >
          {activeTabKey === "teachers management" && <TeachersManagement />}
        </TabItem>

        <TabItem
          title={"Teacher AQ"}
          active={activeTabKey === "academic qualifications"}
          icon={HiDocumentCheck}
        >
          {activeTabKey === "academic qualifications" && <TeacherAQs />}
        </TabItem>
      </Tabs>
    </div>
  );
}
